import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { environment, active, post } from "./helpers";
import { claim, processPost } from "../src/publisher";
import { Meta } from "../src/meta";
import { revisionHash } from "../src/security";
import { one, run, type Post } from "../src/types";

test("Paid Worker retains account-bound exact approval and publishes once without Free CPU evidence", async () => {
  const { env } = environment();
  env.ZERO_COST = "true";
  env.WORKERS_PAID = "true";
  await active(env);
  await run(
    env,
    "UPDATE account_context SET account_id='owner123',reviewed=1 WHERE id=1",
  );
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
      return Response.json({ id: "published-mock" });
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
test("Native production config uses bounded Paid CPU, one Cron and no Actions or other paid product", () => {
  const c = JSON.parse(
    readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"),
  );
  assert.equal(c.vars.WORKERS_PAID, "true");
  assert.equal(c.vars.ZERO_COST, "true");
  assert.equal(c.vars.AI_ENABLED, "false");
  assert.equal(c.limits.cpu_ms, 100);
  assert.deepEqual(c.triggers.crons, ["*/5 * * * *"]);
  assert.equal(c.durable_objects, undefined);
  assert.equal(c.r2_buckets, undefined);
  assert.equal(c.vars.PUBLISHER_EXECUTOR, undefined);
});
