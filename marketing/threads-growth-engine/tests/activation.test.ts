import { test } from "node:test";
import assert from "node:assert/strict";
import { environment } from "./helpers";
import { run, one } from "../src/types";
import { armLive } from "../src/activation";
async function setup() {
  const { env } = environment();
  env.ZERO_COST = "true";
  env.MODE = "REVIEW";
  env.OWNER_LIVE_APPROVAL = "owner-full-live-launch";
  env.EXPECTED_THREADS_USER_ID = "reviewed";
  await run(
    env,
    "UPDATE account_context SET account_id='reviewed',reviewed=1 WHERE id=1",
  );
  await run(
    env,
    "UPDATE provider_health SET valid=1,checked_at=?,max_p99_ms=18,incidents_json='[\"provider_cpu_limit\"]' WHERE id=1",
    new Date().toISOString(),
  );
  return env;
}
test("first LIVE epoch retains staging violation evidence and cannot be reset by review cycling", async () => {
  const env = await setup();
  const first = await armLive(env, {
    authorization_reference: env.OWNER_LIVE_APPROVAL,
  });
  assert.equal(first.already_armed, false);
  const row = await one<any>(env, "SELECT * FROM live_activation");
  assert.match(row.staging_provider_json, /provider_cpu_limit/);
  assert.equal(JSON.parse(row.staging_provider_json).max_p99_ms, 18);
  const health = await one<any>(env, "SELECT * FROM provider_health");
  assert.equal(health.valid, 0);
  const second = await armLive(env, {
    authorization_reference: env.OWNER_LIVE_APPROVAL,
  });
  assert.equal(second.already_armed, true);
  assert.equal(second.first_live_at, first.first_live_at);
  assert.equal((await one<any>(env, "SELECT * FROM provider_health")).valid, 0);
});
test("first LIVE arming rejects missing consent, unpaused state and unknown provider health", async () => {
  const env = await setup();
  await assert.rejects(() =>
    armLive(env, { authorization_reference: "wrong" }),
  );
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.pause',json('false')) WHERE id=1",
  );
  await assert.rejects(() =>
    armLive(env, { authorization_reference: env.OWNER_LIVE_APPROVAL }),
  );
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.pause',json('true')) WHERE id=1",
  );
  await run(env, "UPDATE provider_health SET valid=0 WHERE id=1");
  await assert.rejects(() =>
    armLive(env, { authorization_reference: env.OWNER_LIVE_APPROVAL }),
  );
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM live_activation")).n,
    0,
  );
});

test("a newer bad monitor result cannot be erased by first LIVE arming", async () => {
  const env = await setup();
  const batch = env.DB.batch.bind(env.DB);
  env.DB.batch = (async (statements: any) => {
    await run(
      env,
      "UPDATE provider_health SET valid=0,checked_at=?,incidents_json='[\"provider_quotas_unavailable\"]' WHERE id=1",
      new Date().toISOString(),
    );
    return batch(statements);
  }) as any;
  await assert.rejects(() =>
    armLive(env, { authorization_reference: env.OWNER_LIVE_APPROVAL }),
  );
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM live_activation")).n,
    0,
  );
  const h = await one<any>(env, "SELECT * FROM provider_health");
  assert.equal(h.valid, 0);
  assert.match(h.incidents_json, /provider_quotas_unavailable/);
});
test("non-finite and future staging verification times cannot arm LIVE", async () => {
  for (const at of ["invalid", new Date(Date.now() + 60000).toISOString()]) {
    const env = await setup();
    await run(env, "UPDATE provider_health SET checked_at=? WHERE id=1", at);
    await assert.rejects(() =>
      armLive(env, { authorization_reference: env.OWNER_LIVE_APPROVAL }),
    );
    assert.equal(
      (await one<any>(env, "SELECT count(*) n FROM live_activation")).n,
      0,
    );
  }
});
