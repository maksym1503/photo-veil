import { test } from "node:test";
import assert from "node:assert/strict";
import { environment, active, post, admin } from "./helpers";
import { claim, processPost, tick } from "../src/publisher";
import { Meta } from "../src/meta";
import { one, run, type Post } from "../src/types";
import { revisionHash, seal } from "../src/security";
import { handle } from "../src/worker";

async function fixture() {
  const { env } = environment();
  env.ZERO_COST = "true";
  env.PUBLISHER_EXECUTOR = "github-actions";
  await active(env);
  await run(
    env,
    "UPDATE account_context SET account_id='owner123',reviewed=1 WHERE id=1",
  );
  await run(
    env,
    "INSERT INTO credentials VALUES(1,?,?,?,?,?)",
    "owner123",
    "synthetic",
    await seal(env, "mock", "owner123"),
    new Date(Date.now() - 86400000).toISOString(),
    new Date(Date.now() + 60 * 86400000).toISOString(),
  );
  return env;
}
test("Actions reuses exact approval and publishes once without Worker CPU/canary evidence", async () => {
  const env = await fixture();
  const p = await post(env);
  await run(
    env,
    "UPDATE posts SET account_id='owner123',approved_hash=? WHERE id=?",
    await revisionHash({ ...p, account_id: "owner123" }),
    p.id,
  );
  let published = 0;
  const api = new Meta("mock", "owner123", (async (input: any) => {
    const path = new URL(input).pathname;
    if (path.endsWith("threads_publishing_limit"))
      return Response.json({
        data: [{ quota_usage: 0, config: { quota_total: 250 } }],
      });
    if (path.endsWith("threads_publish")) {
      published++;
      return Response.json({ id: "real-mock-post" });
    }
    if (path.endsWith("threads")) return Response.json({ id: "container" });
    return Response.json({ id: "container", status: "FINISHED" });
  }) as typeof fetch);
  for (let i = 0; i < 5; i++) {
    const current = await claim(env, p.id);
    if (!current) break;
    await processPost(env, current, api);
  }
  assert.equal(published, 1);
  assert.equal(
    (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))?.status,
    "published",
  );
  assert.equal(await claim(env, p.id), null);
});
test("Actions retains emergency pause and dashboard cannot run competing publisher", async () => {
  const env = await fixture();
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.pause',json('true'))",
  );
  let calls = 0;
  assert.deepEqual(
    await tick(env, (async () => {
      calls++;
      throw Error("must not fetch");
    }) as typeof fetch),
    { paused: true },
  );
  assert.equal(calls, 0);
  await assert.rejects(
    () => handle(admin(env, "/api/tick", "POST"), env),
    /publisher_runs_in_actions/,
  );
});

import { phaseDelay } from "../src/schedule";
test("quota checkpoint with an empty next attempt continues immediately; persisted backoff remains bounded", () => {
  const now = Date.parse("2026-12-11T15:00:00Z");
  assert.equal(phaseDelay("", now), 1000);
  assert.equal(phaseDelay("2026-12-11T15:01:00Z", now), 61000);
  assert.equal(phaseDelay("2026-12-11T14:00:00Z", now), 1000);
  assert.equal(phaseDelay("malformed", now), null);
  assert.equal(phaseDelay("2026-12-11T16:00:00Z", now), null);
});
