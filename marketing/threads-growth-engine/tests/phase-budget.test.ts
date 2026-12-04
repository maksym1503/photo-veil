import { test } from "node:test";
import assert from "node:assert/strict";
import { environment, active, post } from "./helpers";
import { tick, processPost, claim } from "../src/publisher";
import { Meta } from "../src/meta";
import { run, one, Post, settings } from "../src/types";
import { revisionHash } from "../src/security";
import { metered } from "../src/meter";
async function setup() {
  const { env, db } = environment();
  env.ZERO_COST = "true";
  await active(env);
  env.EXPECTED_THREADS_USER_ID = "owner123";
  await run(
    env,
    "UPDATE account_context SET account_id='owner123',reviewed=1 WHERE id=1",
  );
  await run(
    env,
    "INSERT INTO credentials VALUES(1,'owner123','test','deliberately-invalid-cipher',?,?)",
    new Date(Date.now() - 86400000).toISOString(),
    new Date(Date.now() + 60 * 86400000).toISOString(),
  );
  return { env, db };
}
test("idle zero-cost tick does not decrypt credentials or call Meta", async () => {
  const { env } = await setup();
  const RealDate = Date;
  const at = RealDate.UTC(2026, 11, 4, 12, 2);
  globalThis.Date = class extends RealDate {
    constructor(v?: any) {
      super(v === undefined ? at : v);
    }
    static now() {
      return at;
    }
  } as typeof Date;
  const original = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw Error("idle provider call");
  }) as typeof fetch;
  try {
    const result = await tick(metered(env).env);
    assert.deepEqual(result, { mode: "LIVE" });
  } finally {
    globalThis.fetch = original;
    globalThis.Date = RealDate;
  }
});
test("quota refresh is a separate generation-bound preparation phase", async () => {
  const { env } = await setup();
  const p = await post(env, {
    account_id: "owner123",
    text: "Before sharing a photo from your driveway, look for the house number.",
  });
  await run(
    env,
    "UPDATE posts SET account_id='owner123',approved_hash=? WHERE id=?",
    await revisionHash({ ...p, account_id: "owner123" }),
    p.id,
  );
  let quotas = 0,
    creates = 0;
  const api = new Meta("test", "owner123", (async (input: any) => {
    if (String(input).includes("threads_publishing_limit")) {
      quotas++;
      return Response.json({
        data: [{ quota_usage: 1, config: { quota_total: 250 } }],
      });
    }
    creates++;
    return Response.json({ id: "container" });
  }) as typeof fetch);
  await processPost(env, (await claim(env, p.id))!, api);
  assert.equal(quotas, 1);
  assert.equal(creates, 0);
  await processPost(env, (await claim(env, p.id))!, api);
  assert.equal(creates, 1);
  assert.equal(quotas, 1);
  assert.equal(
    (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!
      .container_id,
    "container",
  );
  await run(
    env,
    "UPDATE account_context SET generation=generation+1 WHERE id=1",
  );
  const next = await post(env, {
    account_id: "owner123",
    text: "Before posting a kitchen picture, move the mail off the counter.",
  });
  await run(
    env,
    "UPDATE posts SET account_id='owner123',approved_hash=? WHERE id=?",
    await revisionHash({ ...next, account_id: "owner123" }),
    next.id,
  );
  await processPost(env, (await claim(env, next.id))!, api);
  assert.equal(quotas, 2);
  assert.equal(creates, 1);
});
test("cached settings do not defeat a concurrent pause at final intent", async () => {
  const { env: base } = await setup();
  const env = metered(base).env;
  const p = await post(base, {
    account_id: "owner123",
    text: "The family photo can wait while everyone decides whether they want it shared.",
  });
  await run(
    base,
    "UPDATE posts SET account_id='owner123',approved_hash=? WHERE id=?",
    await revisionHash({ ...p, account_id: "owner123" }),
    p.id,
  );
  await settings(env);
  const lease = await claim(env, p.id);
  await run(
    base,
    "UPDATE settings SET value=json_set(value,'$.pause',json('true')) WHERE id=1",
  );
  const { publishIntent } = await import("../src/live-safety");
  await run(base, "UPDATE posts SET status='processing' WHERE id=?", p.id);
  await assert.rejects(() => publishIntent(env, lease!));
  assert.equal(
    (await one<any>(base, "SELECT count(*) n FROM publication_slots")).n,
    0,
  );
});
test("five-minute cron reaches deferred permalink collection when no snapshot is due", async () => {
  const { env } = await setup();
  const { seal } = await import("../src/security");
  await run(
    env,
    "UPDATE credentials SET token_cipher=? WHERE id=1",
    await seal(env, "mock-token", "owner123"),
  );
  const p = await post(env);
  await run(
    env,
    "UPDATE posts SET status='published',account_id='owner123',remote_id='remote-one',published_at=? WHERE id=?",
    new Date().toISOString(),
    p.id,
  );
  const RealDate = Date;
  const at = RealDate.UTC(2026, 11, 4, 12, 40);
  globalThis.Date = class extends RealDate {
    constructor(v?: any) {
      super(v === undefined ? at : v);
    }
    static now() {
      return at;
    }
  } as typeof Date;
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async (input: any) => {
    assert.match(String(input), /remote-one/);
    calls++;
    return Response.json({
      id: "remote-one",
      permalink: "https://www.threads.com/@owner/post/one",
    });
  }) as typeof fetch;
  try {
    const result = await tick(metered(env).env);
    assert.equal((result as any).metadata, true);
    assert.equal(calls, 1);
    assert.equal(
      (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!.permalink,
      "https://www.threads.com/@owner/post/one",
    );
  } finally {
    globalThis.fetch = original;
    globalThis.Date = RealDate;
  }
});
test("lazy Eastern formatters match native Intl output across daylight-saving boundaries", async () => {
  const { localDay, localToUTC } = await import("../src/schedule");
  const native = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  for (const iso of [
    "2026-03-08T06:59:00Z",
    "2026-03-08T07:01:00Z",
    "2026-11-01T05:59:00Z",
    "2026-11-01T06:01:00Z",
    "2026-12-04T16:50:00Z",
  ]) {
    const d = new Date(iso);
    assert.equal(localDay(d), native.format(d));
    assert.equal(localDay(d), native.format(d));
  }
  assert.equal(localToUTC("2026-03-08", 10, 5), "2026-03-08T14:05:00.000Z");
  assert.equal(localToUTC("2026-11-01", 10, 5), "2026-11-01T15:05:00.000Z");
});
