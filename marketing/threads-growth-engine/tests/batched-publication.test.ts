import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { environment, post } from "./helpers";
import { tick } from "../src/publisher";
import { metered } from "../src/meter";
import { Env, Post, one, run, settings } from "../src/types";
import { seal, revisionHash } from "../src/security";
import {
  createSyntheticTransport,
  SYNTHETIC_ACCOUNT,
  SYNTHETIC_TOKEN,
} from "./workerd/live-rehearsal";

const origin = "https://vail-cpu-rehearsal-a1b2c3d4.fixture.workers.dev";
async function fixture(t: TestContext) {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-04T16:12:00.000Z"),
  });
  const { env, db } = environment();
  Object.assign(env, {
    ZERO_COST: "true",
    MODE: "LIVE",
    LIVE_PUBLISHING: "true",
    OWNER_LIVE_APPROVAL: "synthetic-only",
    EXPECTED_THREADS_USER_ID: SYNTHETIC_ACCOUNT,
    LIVE_CANARY_ACCEPTED: "true",
    PUBLIC_ORIGIN: origin,
  });
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.pause',json('false'),'$.dailyVolume',3,'$.linkTarget',1,'$.monthlyBudgetMicros',0)",
  );
  await run(
    env,
    "UPDATE account_context SET account_id=?,generation=1,reviewed=1",
    SYNTHETIC_ACCOUNT,
  );
  await run(
    env,
    "INSERT INTO credentials VALUES(1,?,?,?,?,?)",
    SYNTHETIC_ACCOUNT,
    "synthetic-cpu",
    await seal(env, SYNTHETIC_TOKEN, SYNTHETIC_ACCOUNT),
    new Date(Date.now() - 3600000).toISOString(),
    new Date(Date.now() + 60 * 86400000).toISOString(),
  );
  const initial = await post(env, {
    id: "synthetic-cpu-text",
    text: "Before sharing a kitchen photo, move the paperwork off the counter.",
  });
  await run(
    env,
    "UPDATE posts SET account_id=?,status='processing',container_id='bench-container',ready_at=? WHERE id=?",
    SYNTHETIC_ACCOUNT,
    new Date(Date.now() - 60000).toISOString(),
    initial.id,
  );
  const p = (await one<Post>(
    env,
    "SELECT * FROM posts WHERE id=?",
    initial.id,
  ))!;
  await run(
    env,
    "UPDATE posts SET approved_hash=? WHERE id=?",
    await revisionHash(p),
    p.id,
  );
  await run(
    env,
    "UPDATE provider_health SET checked_at=?,valid=1,incidents_json='[]',max_p99_ms=1,errors=0,sample_count=1 WHERE id=1",
    new Date().toISOString(),
  );
  const transport = createSyntheticTransport(origin);
  return { env, db, id: p.id, transport };
}

// Capture SQL at the real binding boundary; metered() still wraps every operation normally.
function intercept(
  env: Env,
  before: (sql: string[], raw: D1Database) => Promise<void> | void,
  after?: (sql: string[]) => Promise<void> | void,
) {
  const raw = env.DB,
    sqlByStatement = new WeakMap<object, string>();
  const wrap = (stmt: any, sql: string): any => {
    const wrapped = {
      bind: (...args: any[]) => wrap(stmt.bind(...args), sql),
      all: () => stmt.all(),
      run: () => stmt.run(),
      first: (...args: any[]) => stmt.first(...args),
      raw: () => stmt.raw(),
    };
    sqlByStatement.set(wrapped, sql);
    Object.defineProperty(wrapped, "original", { value: stmt });
    return wrapped;
  };
  env.DB = {
    prepare: (sql: string) => wrap(raw.prepare(sql), sql),
    batch: async (stmts: any[]) => {
      const sql = stmts.map((s) => sqlByStatement.get(s) || "unknown");
      await before(sql, raw);
      const result = await raw.batch(stmts.map((s) => s.original || s));
      await after?.(sql);
      return result;
    },
  } as unknown as D1Database;
}
const intent = (sql: string[]) =>
  sql.some(
    (s) =>
      s.startsWith("INSERT INTO operation_guards") &&
      s.includes("count(*) FROM publication_slots"),
  );
const ack = (sql: string[]) =>
  sql.some((s) => s.includes("SET status='published',remote_id="));
async function measured(env: Env, transport: typeof fetch) {
  const measurement = metered(env);
  try {
    return await tick(measurement.env, transport);
  } finally {
    await measurement.flush();
  }
}

for (const mutation of [
  "pause",
  "text edit",
  "account switch",
  "lease expiry",
  "provider becomes invalid",
])
  test(`fresh intent SQL blocks ${mutation} after the full tick dispatch snapshot`, async (t) => {
    const f = await fixture(t);
    let injected = 0;
    intercept(f.env, (sql) => {
      if (!intent(sql)) return;
      injected++;
      if (mutation === "pause")
        f.db.exec(
          "UPDATE settings SET value=json_set(value,'$.pause',json('true'))",
        );
      if (mutation === "text edit")
        f.db.exec(
          "UPDATE posts SET text='A different owner edited draft before publication.' WHERE id='synthetic-cpu-text'",
        );
      if (mutation === "account switch")
        f.db.exec(
          "UPDATE account_context SET generation=generation+1,account_id='synthetic-other',reviewed=0",
        );
      if (mutation === "lease expiry")
        f.db.exec(
          "UPDATE posts SET lease_until='2026-12-04T16:11:59.000Z' WHERE id='synthetic-cpu-text'",
        );
      if (mutation === "provider becomes invalid")
        f.db.exec("UPDATE provider_health SET valid=0");
    });
    await measured(f.env, f.transport.fetcher);
    assert.equal(injected, 1);
    assert.equal(
      f.transport.calls.filter((c) => c.route === "publish").length,
      0,
    );
    assert.equal(
      (await one<any>(f.env, "SELECT count(*) n FROM publication_slots"))!.n,
      0,
    );
    assert.notEqual(
      (await one<Post>(f.env, "SELECT * FROM posts WHERE id=?", f.id))!.status,
      "publishing",
    );
  });

test("competing full tick during final provider call cannot steal ownership or publish twice", async (t) => {
  const f = await fixture(t);
  let competitor: any;
  const transport = (async (input: any, init: any) => {
    competitor = await measured(f.env, f.transport.fetcher);
    return f.transport.fetcher(input, init);
  }) as typeof fetch;
  await measured(f.env, transport);
  assert.deepEqual(competitor, { busy: true });
  assert.equal(
    f.transport.calls.filter((c) => c.route === "publish").length,
    1,
  );
  assert.equal(
    (await one<Post>(f.env, "SELECT * FROM posts WHERE id=?", f.id))!.remote_id,
    "bench-remote",
  );
  assert.equal(
    (await one<any>(f.env, "SELECT count(*) n FROM publication_slots"))!.n,
    1,
  );
});

for (const failure of ["ACK batch unavailable", "audit write rolls back ACK"])
  test(`${failure} after provider200 preserves intent, pauses and never republishes`, async (t) => {
    const f = await fixture(t);
    let failed = false;
    intercept(f.env, (sql) => {
      if (!ack(sql) || failed) return;
      failed = true;
      if (failure === "ACK batch unavailable")
        throw Error("synthetic_ack_unavailable");
      f.db.exec(
        "CREATE TRIGGER synthetic_audit_failure BEFORE INSERT ON events WHEN NEW.kind='meta_api' BEGIN SELECT RAISE(FAIL,'synthetic_audit_failure'); END",
      );
    });
    // Remove the injected one-shot trigger after the failed transactional batch, so ambiguity/audit recovery can persist.
    const intercepted = f.env.DB;
    f.env.DB = {
      prepare: (sql) => intercepted.prepare(sql),
      batch: async (stmts) => {
        try {
          return await intercepted.batch(stmts);
        } catch (e) {
          if (failure === "audit write rolls back ACK")
            f.db.exec("DROP TRIGGER IF EXISTS synthetic_audit_failure");
          throw e;
        }
      },
    } as D1Database;
    await measured(f.env, f.transport.fetcher);
    const p = (await one<Post>(f.env, "SELECT * FROM posts WHERE id=?", f.id))!;
    assert.equal(failed, true);
    assert.equal(p.status, "ambiguous");
    assert.equal(p.remote_id, null);
    assert.equal((await settings(f.env)).pause, true);
    assert.equal(
      (await one<any>(f.env, "SELECT count(*) n FROM publication_slots"))!.n,
      1,
    );
    assert.equal(
      f.transport.calls.filter((c) => c.route === "publish").length,
      1,
    );
    await measured(f.env, f.transport.fetcher);
    assert.equal(
      f.transport.calls.filter((c) => c.route === "publish").length,
      1,
    );
    assert.equal(
      (await one<Post>(f.env, "SELECT * FROM posts WHERE id=?", f.id))!.status,
      "ambiguous",
    );
  });

test("interrupted publishing timeout recovers to ambiguous without any provider retry", async (t) => {
  const f = await fixture(t);
  await run(
    f.env,
    "UPDATE posts SET status='publishing',lease_owner='synthetic-interrupted',lease_until=? WHERE id=?",
    new Date(Date.now() - 1000).toISOString(),
    f.id,
  );
  await run(
    f.env,
    "INSERT INTO publication_slots VALUES(?,?,?,?,?)",
    f.id,
    SYNTHETIC_ACCOUNT,
    "2026-12-04",
    0,
    new Date(Date.now() - 60000).toISOString(),
  );
  await measured(f.env, f.transport.fetcher);
  await measured(f.env, f.transport.fetcher);
  assert.equal(f.transport.calls.length, 0);
  assert.equal(
    (await one<Post>(f.env, "SELECT * FROM posts WHERE id=?", f.id))!.status,
    "ambiguous",
  );
  assert.equal((await settings(f.env)).pause, true);
  assert.equal(
    (await one<any>(f.env, "SELECT count(*) n FROM publication_slots"))!.n,
    1,
  );
});

test("ACK commits remote identity and cleanup atomically before success can be treated as clean", async (t) => {
  const f = await fixture(t);
  let durableAck = false,
    cleanupAfterAck = 0;
  intercept(
    f.env,
    (sql) => {
      if (
        durableAck &&
        sql.some(
          (s) =>
            s.startsWith("DELETE FROM locks") ||
            s.includes("SET lease_owner=NULL"),
        )
      )
        cleanupAfterAck++;
    },
    (sql) => {
      if (!ack(sql)) return;
      const p = f.db
        .prepare("SELECT status,remote_id,lease_owner FROM posts WHERE id=?")
        .get(f.id) as any;
      assert.equal(p.status, "published");
      assert.equal(p.remote_id, "bench-remote");
      assert.equal(p.lease_owner, null);
      assert.equal(
        (f.db.prepare("SELECT count(*) n FROM locks").get() as any).n,
        0,
      );
      assert.equal(
        (
          f.db
            .prepare("SELECT count(*) n FROM events WHERE kind='meta_api'")
            .get() as any
        ).n,
        1,
      );
      durableAck = true;
    },
  );
  await measured(f.env, f.transport.fetcher);
  assert.equal(durableAck, true);
  assert.equal(cleanupAfterAck, 0);
  assert.equal(f.transport.calls.length, 1);
  assert.equal((await settings(f.env)).pause, false);
});

test("future readiness is probed once before a new tick can use a fresh final-phase snapshot", async (t) => {
  const f = await fixture(t);
  await run(
    f.env,
    "UPDATE posts SET ready_at=? WHERE id=?",
    new Date(Date.now() + 60000).toISOString(),
    f.id,
  );
  await measured(f.env, f.transport.fetcher);
  assert.deepEqual(
    f.transport.calls.map((c) => c.route),
    ["ready"],
  );
  const checkpoint = (await one<Post>(
    f.env,
    "SELECT * FROM posts WHERE id=?",
    f.id,
  ))!;
  assert.equal(checkpoint.status, "processing");
  assert.ok(
    checkpoint.ready_at && Date.parse(checkpoint.ready_at) <= Date.now(),
  );
  assert.equal(checkpoint.remote_id, null);
  assert.equal((await settings(f.env)).pause, false);
  assert.equal(
    (await one<any>(f.env, "SELECT count(*) n FROM publication_slots"))!.n,
    0,
  );
  let freshPreparation = 0;
  intercept(f.env, (sql) => {
    if (
      sql.some((s) =>
        s.includes("SET status='ambiguous',last_error='interrupted_publish'"),
      )
    ) {
      freshPreparation++;
      assert.ok(sql.some((s) => s.includes("SELECT h.text FROM posts h JOIN")));
      assert.ok(
        sql.some((s) =>
          s.includes("FROM provider_health h WHERE h.id=1 AND EXISTS"),
        ),
      );
    }
  });
  await measured(f.env, f.transport.fetcher);
  assert.equal(freshPreparation, 1);
  assert.deepEqual(
    f.transport.calls.map((c) => c.route),
    ["ready", "publish"],
  );
  assert.equal(
    (await one<Post>(f.env, "SELECT * FROM posts WHERE id=?", f.id))!.remote_id,
    "bench-remote",
  );
  assert.equal(
    (await one<any>(f.env, "SELECT count(*) n FROM publication_slots"))!.n,
    1,
  );
  assert.equal((await settings(f.env)).pause, false);
});
