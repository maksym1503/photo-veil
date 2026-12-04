import { test } from "node:test";
import assert from "node:assert/strict";
import { environment, post } from "./helpers";
import { inventoryHealth } from "../src/live-safety";
import { run, one } from "../src/types";
import { revisionHash } from "../src/security";
async function setup() {
  const { env } = environment();
  env.ZERO_COST = "true";
  await run(
    env,
    "UPDATE account_context SET account_id='account-a',reviewed=1 WHERE id=1",
  );
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.dailyVolume',3) WHERE id=1",
  );
  return env;
}
async function draft(env: any, account = "account-a") {
  const p = await post(env, {
    text: "Individually approved inventory fixture " + crypto.randomUUID(),
    scheduled_at: new Date(Date.now() + 5 * 86400000).toISOString(),
  });
  await run(
    env,
    "UPDATE posts SET account_id=?,approved_hash=? WHERE id=?",
    account,
    await revisionHash({ ...p, account_id: account }),
    p.id,
  );
}
test("ample inventory is scoped to reviewed account, with no low-supply event", async () => {
  const env = await setup();
  for (let i = 0; i < 21; i++) await draft(env);
  for (let i = 0; i < 3; i++) await draft(env, "account-b");
  const value = await inventoryHealth(env, true);
  assert.deepEqual(value, { approvedFuture: 21, coverageDays: 7, low: false });
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM events WHERE kind='alert'")).n,
    0,
  );
});
test("fresh inventory reuses persisted observation; forced refresh sees new content", async () => {
  const env = await setup();
  await draft(env);
  await inventoryHealth(env, true);
  await draft(env);
  const fresh: any = await inventoryHealth(env);
  assert.equal(fresh.inventory_count, 1);
  const forced: any = await inventoryHealth(env, true);
  assert.equal(forced.approvedFuture, 2);
});
test("low and empty supply notify once per Eastern day, preserving notice during upsert", async () => {
  const env = await setup();
  await inventoryHealth(env, true);
  await inventoryHealth(env, true);
  assert.equal(
    (
      await one<any>(
        env,
        "SELECT count(*) n FROM events WHERE code='awaiting_reviewed_content'",
      )
    ).n,
    1,
  );
  const first = await one<any>(env, "SELECT * FROM live_health");
  await draft(env);
  await inventoryHealth(env, true);
  assert.equal(
    (await one<any>(env, "SELECT * FROM live_health")).inventory_notice_day,
    first.inventory_notice_day,
  );
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM events WHERE kind='alert'")).n,
    1,
  );
  const RealDate = Date;
  const at = RealDate.now() + 86400000;
  globalThis.Date = class extends RealDate {
    constructor(v?: any) {
      super(v === undefined ? at : v);
    }
    static now() {
      return at;
    }
  } as typeof Date;
  try {
    await inventoryHealth(env, true);
  } finally {
    globalThis.Date = RealDate;
  }
  assert.equal(
    (
      await one<any>(
        env,
        "SELECT count(*) n FROM events WHERE code='reviewed_inventory_below_7_days'",
      )
    ).n,
    1,
  );
});
test("unreviewed or disconnected accounts do not count or persist supply", async () => {
  const env = await setup();
  await draft(env);
  await run(env, "UPDATE account_context SET reviewed=0 WHERE id=1");
  assert.equal(await inventoryHealth(env, true), null);
  await run(
    env,
    "UPDATE account_context SET reviewed=1,account_id=NULL WHERE id=1",
  );
  assert.equal(await inventoryHealth(env, true), null);
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM live_health")).n,
    0,
  );
});
test("hourly boundary passing during the query cannot persist an uncounted snapshot", async () => {
  const env = await setup();
  await draft(env);
  const RealDate = Date;
  let at = RealDate.now();
  globalThis.Date = class extends RealDate {
    constructor(v?: any) {
      super(v === undefined ? at : v);
    }
    static now() {
      return at;
    }
  } as typeof Date;
  try {
    await inventoryHealth(env, true);
    await run(
      env,
      "UPDATE live_health SET inventory_checked_at=?",
      new RealDate(at - 3600000 + 1).toISOString(),
    );
    const prepare = env.DB.prepare.bind(env.DB);
    env.DB.prepare = ((sql: string) => {
      const raw: any = prepare(sql);
      if (!sql.includes("target_account")) return raw;
      return {
        bind(...args: any[]) {
          raw.bind(...args);
          return this;
        },
        async first() {
          const result = await raw.first();
          at += 2;
          return result;
        },
      } as any;
    }) as any;
    const result: any = await inventoryHealth(env);
    assert.equal(result.inventory_count, 1);
    assert.equal(
      (await one<any>(env, "SELECT * FROM live_health")).inventory_count,
      1,
    );
  } finally {
    globalThis.Date = RealDate;
  }
});
