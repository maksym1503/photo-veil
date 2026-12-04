import { test } from "node:test";
import assert from "node:assert/strict";
import { environment, post, active } from "./helpers";
import {
  publishIntent,
  dayCapacity,
  recoverUncertain,
  inventoryHealth,
} from "../src/live-safety";
import { run, one, settings, Post } from "../src/types";
import { revisionHash } from "../src/security";
import { tick, processPost, claim } from "../src/publisher";
import { Meta } from "../src/meta";
import { localDay, localToUTC } from "../src/schedule";
async function setup() {
  const { env } = environment();
  env.ZERO_COST = "true";
  await active(env);
  await run(
    env,
    "UPDATE account_context SET account_id='real-account',reviewed=1 WHERE id=1",
  );
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.dailyVolume',5,'$.linkTarget',3) WHERE id=1",
  );
  return env;
}
let serial = 0;
const midday = () => Date.parse(localToUTC(localDay(new Date()), 12, 0));
async function historicalIntent(env: any, p: Post, offset: number) {
  const at = new Date(midday() - offset * 60000);
  await publishIntent(env, p, at);
  await run(
    env,
    "UPDATE posts SET status='published',published_at=? WHERE id=?",
    at.toISOString(),
    p.id,
  );
}
async function ready(env: any, overrides: any = {}) {
  const p = await post(env, {
    text: "Individually reviewed privacy draft " + ++serial,
    account_id: "real-account",
    ...overrides,
  });
  p.account_id = "real-account";
  await run(
    env,
    "UPDATE posts SET account_id='real-account',status='processing',lease_owner='test-worker',lease_until=?,approved_hash=? WHERE id=?",
    new Date(Date.now() + 24 * 3600000).toISOString(),
    await revisionHash(p),
    p.id,
  );
  return (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!;
}
test("all reviewed publications reserve actual Eastern day with hard three/one limits", async () => {
  const env = await setup();
  for (let i = 0; i < 3; i++) {
    const p = await ready(env, { scheduled_at: "2026-01-01T10:00:00Z" });
    await historicalIntent(env, p, (2 - i) * 60);
  }
  await assert.rejects(
    () =>
      ready(env).then((p) =>
        publishIntent(env, p, new Date(midday() + 3600000)),
      ),
    /daily_limit/,
  );
  const c = await dayCapacity(env, "real-account");
  assert.equal(c.n, 3);
  assert.equal(c.daily, 3);
  assert.notEqual(c.day, "2026-01-01");
});
test("linked capacity is atomically limited to one even when dashboard allows more", async () => {
  const env = await setup();
  await publishIntent(
    env,
    await ready(env, {
      campaign_link:
        "https://apps.apple.com/us/app/blur-watermark-metadata/id6822230720",
    }),
  );
  await assert.rejects(
    () =>
      ready(env, {
        campaign_link:
          "https://apps.apple.com/us/app/blur-watermark-metadata/id6822230720",
      }).then((p) => publishIntent(env, p)),
    /promotional_limit/,
  );
  assert.equal((await dayCapacity(env, "real-account")).n, 1);
});
test("concurrent final-day slot claims cannot dispatch a fourth post", async () => {
  const env = await setup();
  for (let i = 0; i < 2; i++)
    await historicalIntent(env, await ready(env), (2 - i) * 60);
  const a = await ready(env),
    b = await ready(env);
  const results = await Promise.allSettled([
    publishIntent(env, a, new Date(midday())),
    publishIntent(env, b, new Date(midday())),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await dayCapacity(env, "real-account")).n, 3);
});
test("failed lease/revision fence rolls back both publication slot and intent", async () => {
  const env = await setup();
  const p = await ready(env);
  await run(env, "UPDATE posts SET lease_owner='new-worker' WHERE id=?", p.id);
  await assert.rejects(
    () => publishIntent(env, p),
    /publish_transition_conflict/,
  );
  assert.equal((await dayCapacity(env, "real-account")).n, 0);
  assert.equal(
    (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!.status,
    "processing",
  );
});
test("Eastern midnight retains old ambiguous capacity and starts a distinct day", async () => {
  const env = await setup();
  const p = await ready(env);
  const before = new Date("2027-01-01T04:57:00Z");
  await run(
    env,
    "UPDATE posts SET lease_until=? WHERE id=?",
    "2027-01-02T00:00:00Z",
    p.id,
  );
  p.lease_until = "2027-01-02T00:00:00Z";
  const day = await publishIntent(env, p, before);
  assert.equal(day, "2026-12-31");
  assert.equal(
    (await dayCapacity(env, "real-account", new Date("2027-01-01T05:00:00Z")))
      .n,
    0,
  );
  assert.equal((await dayCapacity(env, "real-account", before)).n, 1);
});
test("crash ambiguity persists emergency pause and never releases the held slot", async () => {
  const env = await setup();
  const p = await ready(env);
  await publishIntent(env, p);
  await run(env, "UPDATE posts SET lease_until=NULL WHERE id=?", p.id);
  await recoverUncertain(env);
  assert.equal((await settings(env)).pause, true);
  assert.equal(
    (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!.status,
    "ambiguous",
  );
  assert.equal((await dayCapacity(env, "real-account")).n, 1);
});
test("expired credentials persist pause without provider egress", async () => {
  await fixedMinute(12, async () => {
    const env = await setup();
    await run(
      env,
      "INSERT INTO credentials VALUES(1,?,?,?,?,?)",
      "real-account",
      "test",
      "encrypted",
      "2000",
      "2001",
    );
    const result = await tick(env);
    assert.equal((result as any).error, "token_expired");
    assert.equal((await settings(env)).pause, true);
    assert.equal(((await settings(env)) as any).pauseReason, "token_expired");
  });
});
test("empty reviewed inventory is visible and low-supply alerts deduplicate per day", async () => {
  const env = await setup();
  await inventoryHealth(env, true);
  await inventoryHealth(env, true);
  const events = await one<any>(
    env,
    "SELECT count(*) n FROM events WHERE code='awaiting_reviewed_content'",
  );
  assert.equal(events.n, 1);
  const h = await one<any>(env, "SELECT * FROM live_health");
  assert.equal(h.inventory_count, 0);
  assert.equal(h.inventory_low, 1);
  assert.equal(
    (await settings(env)).pause,
    false,
    "empty queue leaves analytics enabled, no filler",
  );
});
test("real account spacing deferral binds the selected account and performs zero Meta calls", async () => {
  const env = await setup();
  const earlier = await ready(env);
  const at = new Date().toISOString();
  await run(
    env,
    "UPDATE posts SET status='published',published_at=? WHERE id=?",
    at,
    earlier.id,
  );
  const candidate = await ready(env, {
    text: "Check a document screenshot for your name and address before sharing it.",
  });
  await run(
    env,
    "UPDATE posts SET status='approved',lease_owner=NULL,lease_until=NULL WHERE id=?",
    candidate.id,
  );
  let calls = 0;
  const api = new Meta("test", "real-account", (async () => {
    calls++;
    return Response.json({});
  }) as typeof fetch);
  await processPost(env, (await claim(env, candidate.id))!, api);
  const saved = await one<Post>(
    env,
    "SELECT * FROM posts WHERE id=?",
    candidate.id,
  );
  assert.equal(calls, 0);
  assert.equal(saved!.last_error, "spacing_limit");
  assert.equal(saved!.attempts, 0);
  assert.equal(Date.parse(saved!.next_attempt_at), Date.parse(at) + 45 * 60000);
});

test("last two minutes before Eastern midnight reject dispatch without an intent or slot", async () => {
  const env = await setup();
  const p = await ready(env);
  await assert.rejects(
    () => publishIntent(env, p, new Date("2027-01-01T04:59:59Z")),
    /day_boundary_guard/,
  );
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM publication_slots")).n,
    0,
  );
  assert.equal(
    (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!.status,
    "processing",
  );
});
test("zero-cost FINISHED checkpoint persists readiness without publishing; stale checkpoint is reprobed", async () => {
  const env = await setup();
  const p = await ready(env, {
    text: "Before sharing a kitchen photo, check the paperwork visible on the counter.",
  });
  await run(
    env,
    "UPDATE posts SET container_id='container-one',ready_at=? WHERE id=?",
    new Date(Date.now() - 11 * 60000).toISOString(),
    p.id,
  );
  const stored = (await one<Post>(
    env,
    "SELECT * FROM posts WHERE id=?",
    p.id,
  ))!;
  let calls = 0;
  const api = new Meta("test", "real-account", (async () => {
    calls++;
    return Response.json({ status: "FINISHED" });
  }) as typeof fetch);
  await processPost(env, stored, api);
  const saved = (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!;
  assert.equal(calls, 1);
  assert.equal(saved.status, "processing");
  assert.ok(Date.parse(saved.ready_at!) > Date.now() - 60000);
  assert.equal(saved.remote_id, null);
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM publication_slots")).n,
    0,
  );
});

test("two distinct concurrent intents share an atomic account spacing exclusion", async () => {
  const env = await setup();
  const a = await ready(env),
    b = await ready(env);
  const results = await Promise.allSettled([
    publishIntent(env, a),
    publishIntent(env, b),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const c = await dayCapacity(env, "real-account");
  assert.equal(c.n, 1);
  assert.equal(c.daily, 3);
});

async function fixedMinute(minute: number, work: () => Promise<void>) {
  const RealDate = Date;
  const at = RealDate.UTC(2026, 11, 3, 14, minute);
  globalThis.Date = class extends RealDate {
    constructor(value?: any) {
      super(value === undefined ? at : value);
    }
    static now() {
      return at;
    }
  } as typeof Date;
  try {
    await work();
  } finally {
    globalThis.Date = RealDate;
  }
}
test("zero-cost LIVE minute40 reaches post insights instead of the monitor-only phase", async () => {
  await fixedMinute(40, async () => {
    const env = await setup();
    env.EXPECTED_THREADS_USER_ID = "real-account";
    const { seal } = await import("../src/security");
    await run(
      env,
      "INSERT INTO credentials VALUES(1,?,?,?,?,?)",
      "real-account",
      "test",
      await seal(env, "test-token", "real-account"),
      new Date(Date.now() - 86400000).toISOString(),
      new Date(Date.now() + 60 * 86400000).toISOString(),
    );
    const p = await ready(env);
    await run(
      env,
      "UPDATE posts SET status='published',remote_id='post-real',published_at=? WHERE id=?",
      new Date(Date.now() - 25 * 3600000).toISOString(),
      p.id,
    );
    const original = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async (input: any) => {
      assert.match(new URL(input).pathname, /insights$/);
      calls++;
      return Response.json({
        data: ["views", "likes", "replies", "reposts", "quotes", "shares"].map(
          (name) => ({ name, values: [{ value: 1 }] }),
        ),
      });
    }) as typeof fetch;
    try {
      const result = await tick(env);
      assert.equal((result as any).postInsights, true);
      assert.equal(calls, 1);
      assert.equal(
        (await one<any>(env, "SELECT count(*) n FROM snapshots")).n,
        1,
      );
    } finally {
      globalThis.fetch = original;
    }
  });
});
test("zero-cost LIVE minute15 runs only the bounded monitor phase", async () => {
  await fixedMinute(15, async () => {
    const env = await setup();
    env.CF_ANALYTICS_TOKEN = "test-only-analytics-token";
    env.CF_ACCOUNT_ID = "a".repeat(32);
    env.CF_WORKER_NAME = "test-worker";
    env.CF_MONITOR_START = new Date(Date.now() - 3600000).toISOString();
    const original = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async (input: any) => {
      assert.equal(
        String(input),
        "https://api.cloudflare.com/client/v4/graphql",
      );
      calls++;
      return Response.json({
        data: {
          viewer: {
            accounts: [
              {
                worker: [],
                accountWorkers: [{ sum: { requests: 10 } }],
                d1: [{ sum: { rowsRead: 10, rowsWritten: 10 } }],
                storage: [],
              },
            ],
          },
        },
      });
    }) as typeof fetch;
    try {
      const result = await tick(env);
      assert.equal((result as any).monitor, true);
      assert.equal((result as any).valid, 1);
      assert.equal(calls, 1);
    } finally {
      globalThis.fetch = original;
    }
  });
});
test("paused LIVE maintenance minute5 still performs bounded retention", async () => {
  await fixedMinute(5, async () => {
    const env = await setup();
    await run(
      env,
      "UPDATE settings SET value=json_set(value,'$.pause',json('true')) WHERE id=1",
    );
    await run(
      env,
      "INSERT INTO events VALUES('expired-event','2000-01-01T00:00:00Z','test',NULL,'redacted')",
    );
    const result = await tick(env);
    assert.equal((result as any).paused, true);
    assert.equal(
      await one(env, "SELECT id FROM events WHERE id='expired-event'"),
      null,
    );
  });
});
