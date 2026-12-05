import { test } from "node:test";
import assert from "node:assert/strict";
import { environment, post } from "./helpers";
import { prepareTick } from "../src/tick-context";
import {
  run,
  one,
  settings,
  enableRequestReads,
  requestRead,
} from "../src/types";

const at = new Date("2026-12-04T16:12:00.000Z");
async function fixture() {
  const { env, db } = environment();
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.pause',json('false'))",
  );
  await run(
    env,
    "UPDATE account_context SET account_id='account-a',reviewed=1,generation=4",
  );
  await run(
    env,
    "INSERT INTO credentials VALUES(1,'account-a','synthetic','encrypted-row-only',?,?)",
    at.toISOString(),
    new Date(at.getTime() + 86400000).toISOString(),
  );
  return { env, db };
}
async function due(env: any, id = "current", updates = "") {
  await post(env, {
    id,
    text: `Before sharing the ${id} photo, move paperwork off the counter.`,
    scheduled_at: new Date(at.getTime() - 60000).toISOString(),
  });
  await run(env, "UPDATE posts SET account_id='account-a' WHERE id=?", id);
  if (updates) await run(env, `UPDATE posts SET ${updates} WHERE id=?`, id);
  return id;
}

test("one batch acquires and claims one due row with shared owner and primes encrypted snapshots", async () => {
  const { env } = await fixture();
  enableRequestReads(env);
  await settings(env);
  await due(env, "a");
  await due(env, "b");
  const raw = env.DB;
  let calls = 0;
  env.DB = {
    ...raw,
    batch: async (stmts: any[]) => {
      calls++;
      return raw.batch(stmts);
    },
  } as D1Database;
  const r = await prepareTick(env, { acquire: true, claim: true, at });
  assert.equal(calls, 1);
  assert.equal(r.held, true);
  assert.equal(r.paused, false);
  assert.equal(r.post?.id, "a");
  assert.equal(r.post?.lease_owner, r.owner);
  assert.equal(
    r.post?.lease_until,
    new Date(at.getTime() + 120000).toISOString(),
  );
  assert.equal(r.view?.postId, "a");
  assert.deepEqual(r.view?.history, []);
  assert.equal(r.credential?.token_cipher, "encrypted-row-only");
  assert.deepEqual(
    await requestRead(env, "account", async () => {
      throw Error("cache miss");
    }),
    r.account,
  );
  assert.deepEqual(
    await requestRead(env, "credentials", async () => {
      throw Error("cache miss");
    }),
    r.credential,
  );
  assert.equal(
    (await one<any>(env, "SELECT lease_owner FROM posts WHERE id='b'"))!
      .lease_owner,
    null,
  );
});

test("paused or unreviewed account never claims", async () => {
  for (const paused of [true, false]) {
    const { env } = await fixture();
    await due(env);
    await run(
      env,
      "UPDATE settings SET value=json_set(value,'$.pause',json(?))",
      paused ? "true" : "false",
    );
    if (!paused) await run(env, "UPDATE account_context SET reviewed=0");
    const r = await prepareTick(env, { acquire: true, claim: true, at });
    assert.equal(r.post, null);
    assert.equal(r.view, null);
    assert.equal(r.paused, paused);
    if (paused) assert.equal(r.held, false);
  }
});

test("no acquisition or no claim option preserves all post leases", async () => {
  for (const acquire of [true, false]) {
    const { env } = await fixture();
    await due(env);
    const r = await prepareTick(env, { acquire, claim: !acquire, at });
    assert.equal(r.held, acquire);
    assert.equal(r.post, null);
    assert.equal(
      (await one<any>(env, "SELECT lease_owner FROM posts"))!.lease_owner,
      null,
    );
  }
});

test("losing invocation cannot claim, mark missed, extend or clean another lock", async () => {
  const { env } = await fixture();
  await due(env);
  await due(env, "old", `scheduled_at='2026-12-04T10:00:00.000Z'`);
  await run(
    env,
    "INSERT INTO locks VALUES('tick','another-owner','2026-12-04T16:13:00.000Z')",
  );
  const r = await prepareTick(env, { acquire: true, claim: true, at });
  assert.equal(r.held, false);
  assert.equal(r.post, null);
  assert.deepEqual(await one(env, "SELECT owner,until_at FROM locks"), {
    owner: "another-owner",
    until_at: "2026-12-04T16:13:00.000Z",
  });
  assert.equal(
    (await one<any>(env, "SELECT status FROM posts WHERE id='old'"))!.status,
    "approved",
  );
});

test("sequential competing invocation cannot steal held post or global lock", async () => {
  const { env } = await fixture();
  await due(env);
  const a = await prepareTick(env, { acquire: true, claim: true, at });
  const b = await prepareTick(env, { acquire: true, claim: true, at });
  assert.equal(a.held, true);
  assert.equal(b.held, false);
  assert.equal(b.post, null);
  assert.equal(
    (await one<any>(env, "SELECT lease_owner FROM posts"))!.lease_owner,
    a.owner,
  );
});

test("expired publishing recovers globally, pauses with one deduplicated alert and never claims", async () => {
  const { env } = await fixture();
  await due(env);
  await due(
    env,
    "uncertain",
    "status='publishing',account_id='account-b',lease_until='2026-12-04T16:11:00.000Z'",
  );
  const a = await prepareTick(env, { acquire: true, claim: true, at });
  assert.equal(a.ambiguous, true);
  assert.equal(a.paused, true);
  assert.equal(a.pauseChanged, true);
  assert.equal(a.held, false);
  assert.equal(a.post, null);
  assert.equal(
    (await one<any>(env, "SELECT status FROM posts WHERE id='uncertain'"))!
      .status,
    "ambiguous",
  );
  const b = await prepareTick(env, { acquire: true, claim: true, at });
  assert.equal(b.pauseChanged, false);
  assert.equal(
    (await one<any>(
      env,
      "SELECT count(*) n FROM events WHERE code='ambiguous_publication'",
    ))!.n,
    1,
  );
});

test("live publishing lease is untouched; only current reviewed account expired schedules become missed", async () => {
  const { env } = await fixture();
  await due(env, "current", "scheduled_at='2026-12-04T10:00:00.000Z'");
  await due(
    env,
    "foreign",
    "account_id='account-b',scheduled_at='2026-12-04T10:00:00.000Z'",
  );
  await due(
    env,
    "live",
    "status='publishing',lease_until='2026-12-04T16:13:00.000Z'",
  );
  const r = await prepareTick(env, { acquire: true, claim: true, at });
  assert.equal(r.ambiguous, false);
  assert.equal(r.post, null);
  assert.equal(
    (await one<any>(env, "SELECT status FROM posts WHERE id='current'"))!
      .status,
    "missed",
  );
  assert.equal(
    (await one<any>(env, "SELECT status FROM posts WHERE id='foreign'"))!
      .status,
    "approved",
  );
  assert.equal(
    (await one<any>(env, "SELECT status FROM posts WHERE id='live'"))!.status,
    "publishing",
  );
});

test("stale lock and post lease are reclaimed but active post lease is skipped", async () => {
  const { env } = await fixture();
  await due(
    env,
    "active",
    "lease_owner='old-active',lease_until='2026-12-04T16:13:00.000Z'",
  );
  await due(
    env,
    "stale",
    "lease_owner='expired',lease_until='2026-12-04T16:11:00.000Z'",
  );
  await run(
    env,
    "INSERT INTO locks VALUES('tick','expired','2026-12-04T16:11:00.000Z')",
  );
  const r = await prepareTick(env, { acquire: true, claim: true, at });
  assert.equal(r.post?.id, "stale");
  assert.equal(r.post?.lease_owner, r.owner);
  assert.equal(
    (await one<any>(env, "SELECT lease_owner FROM posts WHERE id='active'"))!
      .lease_owner,
    "old-active",
  );
});

test("final-phase view selects only registered exact media and bounded same-account history, quota and provider", async () => {
  const { env } = await fixture();
  const media = [
    { key: "approved.png", sha256: "f".repeat(64) },
    { key: "unknown.png", sha256: "e".repeat(64) },
  ];
  await due(
    env,
    "current",
    "status='processing',container_id='container',ready_at='2026-12-04T16:11:00.000Z'",
  );
  await run(
    env,
    "UPDATE posts SET media_json=? WHERE id=?",
    JSON.stringify(media),
    "current",
  );
  await run(
    env,
    "INSERT INTO media VALUES('approved.png',?,'image/png',1024,320,320,'Synthetic card',1)",
    "f".repeat(64),
  );
  for (let i = 0; i < 103; i++)
    await due(env, `history-${i}`, "status='draft'");
  await due(
    env,
    "foreign",
    "account_id='account-b',status='published',published_at='2026-12-04T16:11:00.000Z'",
  );
  await due(
    env,
    "recent",
    "status='published',published_at='2026-12-04T16:10:00.000Z'",
  );
  await run(
    env,
    "INSERT INTO meta_quota VALUES('account-a',4,0,250,'2026-12-04T16:11:00.000Z')",
  );
  const r = await prepareTick(env, { acquire: true, claim: true, at });
  assert.equal(r.view?.history.length, 100);
  assert.ok(
    r.view?.history.every(
      (x) => !x.includes("foreign") && !x.includes("current"),
    ),
  );
  assert.equal(r.view?.recentPublishedAt, "2026-12-04T16:10:00.000Z");
  assert.equal(r.view?.media.length, 1);
  assert.equal(r.view?.media[0].approved, true);
  assert.equal(r.view?.quota?.generation, 4);
  assert.equal(r.view?.providerHealth?.id, 1);
});

test("stale or absent readiness never loads history/provider and mismatched quota generation stays absent", async () => {
  const { env } = await fixture();
  await due(
    env,
    "current",
    "status='processing',container_id='container',ready_at='2026-12-04T15:00:00.000Z'",
  );
  await due(env, "foreign", "account_id='account-b'");
  await run(
    env,
    "INSERT INTO meta_quota VALUES('account-a',3,0,250,'2026-12-04T16:11:00.000Z')",
  );
  const r = await prepareTick(env, { acquire: true, claim: true, at });
  assert.equal(r.post?.id, "current");
  assert.deepEqual(r.view?.history, []);
  assert.equal(r.view?.providerHealth, null);
  assert.equal(r.view?.quota, null);
});

test("consolidated snapshot uses seven statements and matches authoritative optional rows", async () => {
  const { env } = await fixture();
  await due(
    env,
    "current",
    "status='processing',container_id='container',ready_at='2026-12-04T16:12:00.000Z'",
  );
  const media = ["z.png", "a.png"];
  for (const key of media)
    await run(
      env,
      "INSERT INTO media VALUES(?,?,'image/png',1024,320,320,?,1)",
      key,
      "f".repeat(64),
      key,
    );
  await run(
    env,
    "UPDATE posts SET media_json=? WHERE id='current'",
    JSON.stringify(media.map((key) => ({ key, sha256: "f".repeat(64) }))),
  );
  for (let i = 0; i < 105; i++)
    await due(
      env,
      `history-${i}`,
      `status='draft',scheduled_at='2026-12-05T${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}:00.000Z'`,
    );
  await run(
    env,
    "INSERT INTO meta_quota VALUES('account-a',4,3,250,'2026-12-04T16:11:00.000Z')",
  );
  const raw = env.DB;
  env.DB = {
    ...raw,
    batch: async (stmts: any[]) => {
      assert.equal(stmts.length, 7);
      return raw.batch(stmts);
    },
  } as D1Database;
  const r = await prepareTick(env, { acquire: true, claim: true, at });
  assert.deepEqual(
    r.view?.media.map((m) => m.key),
    media,
  );
  const expected = await raw
    .prepare(
      "SELECT text FROM posts WHERE account_id='account-a' AND id!='current' AND status NOT IN ('cancelled','failed') ORDER BY scheduled_at DESC LIMIT 100",
    )
    .all();
  assert.deepEqual(
    r.view?.history,
    expected.results.map((h: any) => h.text),
  );
  assert.deepEqual(
    r.account,
    await raw.prepare("SELECT * FROM account_context").first(),
  );
  const credential: any = await raw
    .prepare("SELECT * FROM credentials")
    .first();
  delete credential.id;
  assert.deepEqual(r.credential, credential);
  assert.deepEqual(
    r.view?.quota,
    await raw.prepare("SELECT * FROM meta_quota").first(),
  );
  assert.deepEqual(
    r.view?.providerHealth,
    await raw.prepare("SELECT * FROM provider_health").first(),
  );
});

test("malformed consolidated values fail closed before any request cache is primed", async () => {
  const corruptions: Record<string, unknown>[] = [
    { history_json: null },
    { history_json: "{}" },
    { history_json: "[null]" },
    { media_json: "[{}]" },
    { media_json: "not json" },
    { credential_json: "{}" },
    { quota_json: "{}" },
    { provider_json: "{}" },
    { account_json: "{}" },
    { recent_published_at: 42 },
    { settings_value: "{}" },
    { ambiguous: null },
  ];
  for (const corruption of corruptions) {
    const { env } = await fixture();
    enableRequestReads(env);
    await due(env);
    const raw = env.DB;
    env.DB = {
      ...raw,
      batch: async (stmts: any[]) => {
        const r = await raw.batch(stmts);
        Object.assign(r[6].results[0]!, corruption);
        return r;
      },
    } as D1Database;
    await assert.rejects(prepareTick(env, { acquire: true, claim: true, at }), {
      code: "tick_snapshot_malformed",
    });
    assert.equal(
      await requestRead(env, "account", async () => "not primed"),
      "not primed",
    );
  }
});

test("missing settings/context are distinct failures and batch failure rolls back leases", async () => {
  for (const table of ["settings", "account_context"]) {
    const { env } = await fixture();
    await run(env, `DELETE FROM ${table}`);
    await assert.rejects(prepareTick(env, { acquire: true, claim: true, at }), {
      code:
        table === "settings"
          ? "settings_schema_missing"
          : "account_schema_missing",
    });
  }
  const { env } = await fixture();
  await due(env);
  const raw = env.DB;
  env.DB = {
    ...raw,
    batch: async (stmts: any[]) =>
      raw.batch([
        ...stmts,
        raw.prepare("INSERT INTO operation_guards VALUES('bad',0)"),
      ]),
  } as D1Database;
  await assert.rejects(prepareTick(env, { acquire: true, claim: true, at }));
  assert.equal(
    (await raw
      .prepare("SELECT lease_owner FROM posts WHERE id='current'")
      .first<any>())!.lease_owner,
    null,
  );
  assert.equal(await raw.prepare("SELECT owner FROM locks").first(), null);
});

test("readiness window endpoints include exactly ten minutes ago through now, never the future", async () => {
  for (const [ready, eligible] of [
    ["2026-12-04T16:02:00.000Z", true],
    ["2026-12-04T16:01:59.999Z", false],
    ["2026-12-04T16:12:00.000Z", true],
    ["2026-12-04T16:12:00.001Z", false],
  ] as const) {
    const { env } = await fixture();
    await due(
      env,
      "current",
      `status='processing',container_id='container',ready_at='${ready}'`,
    );
    await due(env, "history", "status='draft'");
    const r = await prepareTick(env, { acquire: true, claim: true, at });
    assert.equal(r.view?.history.length, eligible ? 1 : 0);
    assert.equal(!!r.view?.providerHealth, eligible);
  }
});
