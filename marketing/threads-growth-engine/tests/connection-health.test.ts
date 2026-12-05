import { test } from "node:test";
import assert from "node:assert/strict";
import { environment, post } from "./helpers";
import { verifyConnectedProfile } from "../src/connection-health";
import { seal } from "../src/security";
import { run, one, settings } from "../src/types";
async function setup() {
  const { env } = environment();
  env.ZERO_COST = "true";
  await run(
    env,
    "UPDATE account_context SET account_id='owner123',reviewed=1 WHERE id=1",
  );
  await run(
    env,
    "INSERT INTO accounts VALUES('owner123','previous.name',?)",
    new Date().toISOString(),
  );
  await run(
    env,
    "INSERT INTO credentials VALUES(1,'owner123','previous.name',?,?,?)",
    await seal(env, "mock-token", "owner123"),
    new Date().toISOString(),
    new Date(Date.now() + 60 * 86400000).toISOString(),
  );
  return env;
}
const input = { account_id: "owner123", expected_generation: 0 };
const response = (id = "owner123", username = "current.name") =>
  (async () => Response.json({ id, username })) as typeof fetch;
test("same immutable account synchronizes public alias without changing review, generation or post approval", async () => {
  const env = await setup();
  const p = await post(env);
  const result = await verifyConnectedProfile(env, input, response());
  assert.equal(result.username, "current.name");
  assert.equal(result.aliasUpdated, true);
  assert.equal(
    (await one<any>(env, "SELECT username FROM credentials")).username,
    "current.name",
  );
  assert.equal(
    (await one<any>(env, "SELECT username FROM accounts")).username,
    "current.name",
  );
  assert.deepEqual(
    await one(
      env,
      "SELECT account_id,generation,reviewed FROM account_context",
    ),
    { account_id: "owner123", generation: 0, reviewed: 1 },
  );
  assert.equal(
    (await one<any>(env, "SELECT approved_hash FROM posts WHERE id=?", p.id))
      .approved_hash,
    p.approved_hash,
  );
  const audit = await one<any>(
    env,
    "SELECT code FROM events WHERE kind='account_profile'",
  );
  assert.equal(audit.code, "alias:previous.name:current.name");
});
test("changed provider identity pauses and cannot update local alias or approve the replacement", async () => {
  const env = await setup();
  await assert.rejects(
    () => verifyConnectedProfile(env, input, response("other-account")),
    /account_mismatch/,
  );
  assert.equal((await settings(env)).pause, true);
  assert.equal(((await settings(env)) as any).pauseReason, "account_mismatch");
  assert.equal(
    (await one<any>(env, "SELECT username FROM credentials")).username,
    "previous.name",
  );
});
test("account generation changes during official response reject the entire metadata transaction", async () => {
  const env = await setup();
  const transport = (async () => {
    await run(
      env,
      "UPDATE account_context SET generation=generation+1 WHERE id=1",
    );
    return Response.json({ id: "owner123", username: "current.name" });
  }) as typeof fetch;
  await assert.rejects(
    () => verifyConnectedProfile(env, input, transport),
    /profile_verification_conflict/,
  );
  assert.equal(
    (await one<any>(env, "SELECT username FROM credentials")).username,
    "previous.name",
  );
  assert.equal(
    (
      await one<any>(
        env,
        "SELECT count(*) n FROM events WHERE kind='account_profile'",
      )
    ).n,
    0,
  );
});
test("unchanged alias still checks account generation after provider response", async () => {
  const env = await setup();
  const transport = (async () => {
    await run(
      env,
      "UPDATE account_context SET generation=generation+1 WHERE id=1",
    );
    return Response.json({ id: "owner123", username: "previous.name" });
  }) as typeof fetch;
  await assert.rejects(
    () => verifyConnectedProfile(env, input, transport),
    /profile_verification_conflict/,
  );
});
test("wrong expected binding or unreviewed account reaches no provider", async () => {
  const env = await setup();
  let calls = 0;
  const transport = (async () => {
    calls++;
    return Response.json({});
  }) as typeof fetch;
  await assert.rejects(() =>
    verifyConnectedProfile(
      env,
      { ...input, expected_generation: 1 },
      transport,
    ),
  );
  await run(env, "UPDATE account_context SET reviewed=0 WHERE id=1");
  await assert.rejects(() => verifyConnectedProfile(env, input, transport));
  assert.equal(calls, 0);
});
test("same alias returns verified identity without fabricating a metadata change", async () => {
  const env = await setup();
  const result = await verifyConnectedProfile(
    env,
    input,
    response("owner123", "previous.name"),
  );
  assert.equal(result.verified, true);
  assert.equal(result.aliasUpdated, false);
  assert.equal(
    (
      await one<any>(
        env,
        "SELECT count(*) n FROM events WHERE kind='account_profile'",
      )
    ).n,
    0,
  );
});
test("unreadable credentials persist pause without provider egress", async () => {
  const env = await setup();
  await run(env, "UPDATE credentials SET token_cipher='invalid' WHERE id=1");
  let calls = 0;
  await assert.rejects(
    () =>
      verifyConnectedProfile(env, input, (async () => {
        calls++;
        return Response.json({});
      }) as typeof fetch),
    /token_decryption_failed/,
  );
  assert.equal(calls, 0);
  assert.equal(
    ((await settings(env)) as any).pauseReason,
    "token_decryption_failed",
  );
});
