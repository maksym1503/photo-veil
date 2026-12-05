import { test } from "node:test";
import assert from "node:assert/strict";
import { environment } from "./helpers";
import { run, one } from "../src/types";
import {
  seal,
  contentHash,
  revisionHash,
  mediaSignature,
} from "../src/security";
import fixture, {
  createSyntheticTransport,
  guardedRehearsalBinding,
  reservedRehearsalMinute,
  SYNTHETIC_ACCOUNT,
  SYNTHETIC_TOKEN,
  SYNTHETIC_KEY,
  SYNTHETIC_PERMALINK,
  RehearsalEnv,
} from "./workerd/live-rehearsal";
const origin = "https://vail-cpu-rehearsal-a1b2c3d4.fixture.workers.dev";
function configured() {
  const { env, db } = environment();
  return {
    env: Object.assign(env, {
      REHEARSAL: "synthetic-only",
      REHEARSAL_DB_NAME: "vail-cpu-rehearsal-a1b2c3d4",
      REHEARSAL_PHASE: "quota",
      PUBLIC_ORIGIN: origin,
      EXPECTED_THREADS_USER_ID: SYNTHETIC_ACCOUNT,
      TOKEN_ENCRYPTION_KEY: SYNTHETIC_KEY,
      MODE: "LIVE",
      LIVE_PUBLISHING: "true",
      OWNER_LIVE_APPROVAL: "synthetic-only",
      ZERO_COST: "true",
      LIVE_CANARY_ACCEPTED: "true",
    }) as RehearsalEnv,
    db,
  };
}
const headers = { Authorization: "Bearer " + SYNTHETIC_TOKEN };
function probe(env: RehearsalEnv, phase = env.REHEARSAL_PHASE!, auth = true) {
  return new Request(origin + "/probe", {
    method: "POST",
    headers: {
      ...(auth ? { Authorization: "Bearer " + env.ADMIN_TOKEN } : {}),
      "x-rehearsal-phase": phase,
      ...(env.REHEARSAL_RUN_NONCE !== undefined
        ? { "x-rehearsal-run-nonce": env.REHEARSAL_RUN_NONCE }
        : {}),
    },
  });
}
async function seed(env: RehearsalEnv, image = false) {
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.pause',json('false'),'$.dailyVolume',3,'$.linkTarget',1,'$.monthlyBudgetMicros',0,'$.autoGenerate',json('false')) WHERE id=1",
  );
  await run(
    env,
    "UPDATE account_context SET account_id=?,generation=0,reviewed=1 WHERE id=1",
    SYNTHETIC_ACCOUNT,
  );
  await run(
    env,
    "INSERT INTO credentials VALUES(1,?,?,?,?,?)",
    SYNTHETIC_ACCOUNT,
    "synthetic-cpu",
    await seal(env, SYNTHETIC_TOKEN, SYNTHETIC_ACCOUNT),
    new Date(Date.now() - 2 * 86400000).toISOString(),
    new Date(Date.now() + 60 * 86400000).toISOString(),
  );
  for (let i = 0; i < 98; i++)
    await run(
      env,
      "INSERT INTO posts(id,text,category,topic,scheduled_at,content_hash,account_id) VALUES(?,?,'everyday','synthetic',?,?,?)",
      "synthetic-history-" + String(i).padStart(3, "0"),
      `Historical synthetic fixture ${i} token-${i} paper-${i} lamp-${i}`,
      new Date(Date.now() + 86400000 + i * 60000).toISOString(),
      "synthetic-hash-" + i,
      SYNTHETIC_ACCOUNT,
    );
  const media = image
    ? [
        {
          key: "synthetic-example.png",
          sha256: "f".repeat(64),
          mime: "image/png",
          bytes: 1024,
          width: 320,
          height: 320,
          alt: "Synthetic test image for transport rehearsal",
          approved: true,
        },
      ]
    : [];
  if (image)
    await run(
      env,
      "INSERT INTO media VALUES(?,?,?,?,?,?,?,1)",
      "synthetic-example.png",
      "f".repeat(64),
      "image/png",
      1024,
      320,
      320,
      "Synthetic test image for transport rehearsal",
    );
  const p = {
    id: image ? "synthetic-cpu-image" : "synthetic-cpu-text",
    text: "Before sharing a kitchen photo, move the paperwork off the counter.",
    scheduled_at: new Date(Date.now() - 60000).toISOString(),
    campaign_link: null,
    media_json: JSON.stringify(media),
    account_id: SYNTHETIC_ACCOUNT,
  };
  await run(
    env,
    "INSERT INTO posts(id,text,category,topic,scheduled_at,media_json,content_hash,approved_hash,account_id,status) VALUES(?,?,'everyday','synthetic current',?,?,?,?,?,'approved')",
    p.id,
    p.text,
    p.scheduled_at,
    p.media_json,
    await contentHash(p.text),
    await revisionHash(p),
    p.account_id,
  );
  await run(
    env,
    "UPDATE provider_health SET checked_at=?,valid=1,incidents_json='[]',max_p99_ms=1,errors=0,sample_count=1 WHERE id=1",
    new Date().toISOString(),
  );
  return p.id;
}

test("synthetic transport permits only deterministic documented quota/create/ready/publish/info calls", async () => {
  const t = createSyntheticTransport(origin);
  const q = await t.fetcher(
    `https://graph.threads.com/v1.0/${SYNTHETIC_ACCOUNT}/threads_publishing_limit?fields=quota_usage,config`,
    { headers },
  );
  assert.equal(((await q.json()) as any).data[0].config.quota_total, 250);
  const c = await t.fetcher(
    `https://graph.threads.com/v1.0/${SYNTHETIC_ACCOUNT}/threads`,
    {
      method: "POST",
      headers,
      body: new URLSearchParams({
        media_type: "TEXT",
        text: "A synthetic privacy rehearsal example.",
      }),
    },
  );
  assert.equal(((await c.json()) as any).id, "bench-container");
  const ready = await t.fetcher(
    "https://graph.threads.com/v1.0/bench-container?fields=id,status,error_message",
    { headers },
  );
  assert.equal(((await ready.json()) as any).status, "FINISHED");
  const pub = await t.fetcher(
    `https://graph.threads.com/v1.0/${SYNTHETIC_ACCOUNT}/threads_publish`,
    {
      method: "POST",
      headers,
      body: new URLSearchParams({ creation_id: "bench-container" }),
    },
  );
  assert.equal(((await pub.json()) as any).id, "bench-remote");
  const info = await t.fetcher(
    "https://graph.threads.com/v1.0/bench-remote?fields=id,permalink,text,timestamp",
    { headers },
  );
  assert.equal(((await info.json()) as any).permalink, SYNTHETIC_PERMALINK);
  assert.equal(t.calls.length, 5);
});

test("unknown origins, real identities, refresh/OAuth, extra fields and nonfake bearers are rejected with no fallback", async () => {
  const t = createSyntheticTransport(origin);
  const urls = [
    "https://example.invalid/v1.0/bench-container?fields=id,status,error_message",
    "http://graph.threads.com/v1.0/bench-container?fields=id,status,error_message",
    "https://graph.threads.com/v1.0/other-account/threads",
    "https://graph.threads.com/refresh_access_token?grant_type=th_refresh_token",
    "https://graph.threads.com/oauth/access_token",
    "https://graph.threads.com/v1.0/me?fields=id,username",
    "https://graph.threads.com/v1.0/bench-container?fields=id,status,error_message&extra=1",
  ];
  for (const url of urls)
    await assert.rejects(
      () => t.fetcher(url, { headers }),
      /synthetic_transport_rejected/,
    );
  await assert.rejects(
    () =>
      t.fetcher(
        "https://graph.threads.com/v1.0/bench-container?fields=id,status,error_message",
        { headers: { Authorization: "Bearer another-token" } },
      ),
    /synthetic_transport_rejected/,
  );
  assert.equal(t.calls.length, 0);
  assert.throws(
    () => createSyntheticTransport("https://production.example"),
    /synthetic_transport_rejected/,
  );
});

test("IMAGE transport accepts only the fake registered asset on this owned bench origin", async () => {
  const { env } = configured();
  const signature = await mediaSignature(
    env,
    "synthetic-example.png",
    "f".repeat(64),
    9999999999,
  );
  assert.match(signature, /^[A-Za-z0-9_-]{43}$/);
  const t = createSyntheticTransport(origin),
    url =
      origin +
      "/delivery/synthetic-example.png?expires=9999999999&sha=" +
      "f".repeat(64) +
      "&sig=" +
      signature;
  const body = {
    media_type: "IMAGE",
    text: "A synthetic image transport rehearsal.",
    alt_text: "Synthetic test image",
    image_url: url,
  };
  assert.equal(
    (
      (await (
        await t.fetcher(
          `https://graph.threads.com/v1.0/${SYNTHETIC_ACCOUNT}/threads`,
          { method: "POST", headers, body: new URLSearchParams(body) },
        )
      ).json()) as any
    ).id,
    "bench-container",
  );
  for (const bad of [
    url.replace(origin, "https://other.invalid"),
    url.replace("synthetic-example.png", "personal-photo.png"),
    url.replace("sha=" + "f".repeat(64), "sha=" + "e".repeat(64)),
    url.replace(signature, "a".repeat(64)),
  ])
    await assert.rejects(
      () =>
        t.fetcher(
          `https://graph.threads.com/v1.0/${SYNTHETIC_ACCOUNT}/threads`,
          {
            method: "POST",
            headers,
            body: new URLSearchParams({ ...body, image_url: bad }),
          },
        ),
      /synthetic_transport_rejected/,
    );
  assert.equal(t.calls.length, 1);
});

test("only authenticated POST/probe exists; phase propagation guard performs no DB reads", async () => {
  const { env } = configured();
  let reads = 0;
  env.DB = {
    prepare() {
      reads++;
      throw Error("must not read");
    },
  } as any;
  assert.equal(
    (await fixture.fetch(new Request(origin + "/probe"), env)).status,
    404,
  );
  assert.equal(
    (await fixture.fetch(probe(env, "quota", false), env)).status,
    401,
  );
  const mismatch = await fixture.fetch(probe(env, "create"), env);
  assert.equal(mismatch.status, 409);
  assert.equal(((await mismatch.json()) as any).error, "version_propagating");
  assert.equal(reads, 0);
});

test("isolation refuses production-capable secrets, wrong dedicated DB identity and wrong key before DB access", async () => {
  const patches = [
    { REHEARSAL: "no" },
    { REHEARSAL_DB_NAME: "another-database" },
    { PUBLIC_ORIGIN: "https://production.example" },
    { EXPECTED_THREADS_USER_ID: "nonfixture-account" },
    { TOKEN_ENCRYPTION_KEY: "not-the-fixture-key" },
    { THREADS_APP_SECRET: "forbidden" },
    { CF_ANALYTICS_TOKEN: "forbidden" },
    { OPENAI_API_KEY: "forbidden" },
    { ALERT_WEBHOOK_URL: "https://alerts.invalid" },
  ];
  for (const patch of patches) {
    const { env } = configured();
    Object.assign(env, patch);
    env.DB = {
      prepare() {
        throw Error("must not read");
      },
    } as any;
    const r = await fixture.fetch(probe(env), env);
    assert.equal(r.status, 403);
    assert.equal(
      ((await r.json()) as any).error,
      "synthetic_isolation_required",
    );
  }
  assert.equal(SYNTHETIC_KEY, Buffer.alloc(32, 7).toString("base64"));
});

test("reserved scheduler minutes are explicit and cannot call an unmocked monitor/maintenance phase", () => {
  for (let minute = 0; minute < 60; minute++)
    assert.equal(
      reservedRehearsalMinute(minute),
      minute % 15 === 0 || minute === 5,
    );
});

test("dedicated data contamination is rejected, or special minute defers without changing it", async () => {
  const { env, db } = configured();
  await seed(env);
  await run(
    env,
    "UPDATE account_context SET account_id='nonfixture-account' WHERE id=1",
  );
  const before = db.prepare("SELECT total_changes() n").get() as any;
  const r = await fixture.fetch(probe(env), env);
  assert.equal(r.status, 409);
  const body = (await r.json()) as any;
  assert.ok(
    ["synthetic_data_required", "scheduler_phase_reserved"].includes(
      body.error,
    ),
  );
  const after = db.prepare("SELECT total_changes() n").get() as any;
  assert.equal(after.n, before.n);
});

test("real tick uses only synthetic transport through all four states for TEXT and IMAGE", async (t) => {
  // Unit-test clock only. The deployed fixture and native rehearsal never replace Date.
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2026-12-04T12:12:00Z"),
  });
  for (const image of [false, true]) {
    const { env } = configured();
    const id = await seed(env, image);
    for (const [phase, status] of [
      ["quota", 201],
      ["create", 202],
      ["ready", 203],
      ["publish", 200],
    ] as const) {
      env.REHEARSAL_PHASE = (image ? "image-" : "") + phase;
      env.REHEARSAL_RUN_NONCE = crypto.randomUUID().replaceAll("-", "");
      await run(env, "UPDATE posts SET next_attempt_at='' WHERE id=?", id);
      const r = await fixture.fetch(probe(env), env),
        body = (await r.json()) as any;
      assert.equal(r.status, status, JSON.stringify(body));
      assert.equal(body.account, SYNTHETIC_ACCOUNT);
      assert.equal(body.phase, env.REHEARSAL_PHASE);
      assert.equal(body.ncalls, 1);
      assert.equal(body.calls[0].route, phase);
      assert.equal(body.result.processed, id);
      assert.equal(body.result.busy, false);
      assert.equal(body.result.error, null);
      assert.equal(body.nativeBridgeCounts.fixtureExtraBridges, 0);
      assert.equal(
        body.nativeBridgeCounts.fixtureSQLOverhead,
        body.nativeBridgeCounts.bridges * 3,
      );
      assert.equal(body.proof.committedPhase, true);
      assert.equal(body.proof.audit, true);
      assert.ok(body.proof.batchNumber < body.nativeBridgeCounts.bridges);
      if (phase === "publish") assert.equal(body.proof.publishedEvent, true);
      if (phase === "quota") {
        assert.equal(body.quotaFresh, true);
        const quota = await one<any>(
          env,
          "SELECT checked_at,generation FROM meta_quota WHERE account_id=?",
          SYNTHETIC_ACCOUNT,
        );
        assert.equal(quota.generation, 0);
        assert.ok(Date.now() - Date.parse(quota.checked_at) < 10000);
      }
      assert.ok(!JSON.stringify(body).includes(SYNTHETIC_TOKEN));
      assert.ok(!JSON.stringify(body).includes(SYNTHETIC_KEY));
    }
    const final = await one<any>(
      env,
      "SELECT status,remote_id FROM posts WHERE id=?",
      id,
    );
    assert.deepEqual(final, { status: "published", remote_id: "bench-remote" });
    assert.equal(
      (await one<any>(env, "SELECT count(*) n FROM publication_slots"))!.n,
      1,
    );
    assert.equal(
      (await one<any>(env, "SELECT invocations FROM usage_daily"))!.invocations,
      4,
    );
  }
});

test("quota cannot report success when tick is busy or has no eligible post", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2026-12-04T12:12:00Z"),
  });
  for (const blocked of ["busy", "noop"]) {
    const { env } = configured();
    const id = await seed(env);
    if (blocked === "busy")
      await run(
        env,
        "INSERT INTO locks VALUES('tick','synthetic-owner',?)",
        new Date(Date.now() + 60000).toISOString(),
      );
    else
      await run(
        env,
        "UPDATE posts SET next_attempt_at=? WHERE id=?",
        new Date(Date.now() + 60000).toISOString(),
        id,
      );
    const r = await fixture.fetch(probe(env), env),
      body = (await r.json()) as any;
    assert.equal(r.status, 500);
    assert.equal(body.ncalls, 0);
    assert.equal(body.quotaFresh, false);
    assert.equal(body.result.processed, null);
    assert.equal(body.result.busy, blocked === "busy");
    assert.equal(
      await one(
        env,
        "SELECT account_id FROM meta_quota WHERE account_id=?",
        SYNTHETIC_ACCOUNT,
      ),
      null,
    );
  }
});

function fixedClock(t: import("node:test").TestContext) {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2026-12-04T12:12:00Z"),
  });
}
function snapshot(db: any) {
  return JSON.stringify(
    [
      "posts",
      "settings",
      "account_context",
      "credentials",
      "events",
      "usage_daily",
      "locks",
      "operation_guards",
      "meta_quota",
    ].map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()),
  );
}

test("transactional preflight rejects contamination before all core, event and usage writes", async (t) => {
  fixedClock(t);
  for (const contamination of ["account", "count", "media", "phase"]) {
    const { env, db } = configured();
    const id = await seed(env);
    if (contamination === "account")
      db.exec("UPDATE account_context SET account_id='nonfixture-account'");
    if (contamination === "count")
      db.exec("DELETE FROM posts WHERE id='synthetic-history-097'");
    if (contamination === "media")
      db.exec(
        "UPDATE posts SET media_json='[{}]' WHERE id='synthetic-cpu-text'",
      );
    if (contamination === "phase") env.REHEARSAL_PHASE = "create";
    const before = snapshot(db);
    const r = await fixture.fetch(probe(env), env);
    assert.equal(r.status, 409);
    assert.equal(((await r.json()) as any).error, "synthetic_data_required");
    assert.equal(snapshot(db), before);
    assert.equal(
      (await one<any>(env, "SELECT count(*) n FROM operation_guards"))!.n,
      0,
    );
    assert.equal(
      (await one<any>(env, "SELECT lease_owner FROM posts WHERE id=?", id))!
        .lease_owner,
      null,
    );
  }
});

test("guard wrapper routes first/all/run and meter flush through existing guarded bridges", async (t) => {
  fixedClock(t);
  const { env } = configured();
  const id = await seed(env);
  const guarded = guardedRehearsalBinding(env, id, "quota", Date.now());
  const binding = guarded.binding;
  assert.deepEqual(await binding.prepare("SELECT 7 n").first(), { n: 7 });
  assert.equal(await binding.prepare("SELECT 8 n").first("n"), 8);
  assert.deepEqual((await binding.prepare("SELECT 9 n").all()).results, [
    { n: 9 },
  ]);
  await binding
    .prepare("UPDATE posts SET last_error='synthetic-wrapper' WHERE id=?")
    .bind(id)
    .run();
  assert.equal(guarded.statistics().nativeBatches, 4);
  assert.equal(guarded.statistics().fixtureStatements, 12);
  assert.equal(guarded.proof(), null);
  assert.equal(
    (await one<any>(env, "SELECT last_error FROM posts WHERE id=?", id))!
      .last_error,
    "synthetic-wrapper",
  );
});

test("identity guard also prevents cleanup and meter writes after an initial successful batch", async (t) => {
  fixedClock(t);
  const { env, db } = configured();
  const id = await seed(env);
  const guarded = guardedRehearsalBinding(env, id, "quota", Date.now());
  const { metered } = await import("../src/meter");
  const measurement = metered({ ...env, DB: guarded.binding });
  await one(measurement.env, "SELECT 1 n");
  db.exec("UPDATE account_context SET account_id='nonfixture-account'");
  const before = snapshot(db);
  await assert.rejects(() =>
    guarded.binding.prepare("UPDATE posts SET lease_owner=NULL").run(),
  );
  await assert.rejects(() => measurement.flush());
  await assert.rejects(() =>
    guarded.binding
      .prepare(
        "INSERT INTO events VALUES('synthetic','now','alert',NULL,'synthetic')",
      )
      .run(),
  );
  assert.equal(snapshot(db), before);
});

test("core batch rollback remains atomic and valid synthetic error/ambiguous cleanup remains allowed", async (t) => {
  fixedClock(t);
  const { env, db } = configured();
  const id = await seed(env);
  const guarded = guardedRehearsalBinding(env, id, "quota", Date.now()),
    binding = guarded.binding;
  await binding.prepare("SELECT 1 n").first();
  const before = snapshot(db);
  await assert.rejects(() =>
    binding.batch([
      binding
        .prepare("UPDATE posts SET last_error='must-rollback' WHERE id=?")
        .bind(id),
      binding.prepare(
        "INSERT INTO operation_guards VALUES('synthetic-bad-core',0)",
      ),
    ]),
  );
  assert.equal(snapshot(db), before);
  await binding.batch([
    binding
      .prepare(
        "UPDATE posts SET status='ambiguous',last_error='synthetic_error' WHERE id=?",
      )
      .bind(id),
    binding.prepare(
      "UPDATE settings SET value=json_set(value,'$.pause',json('true'))",
    ),
    binding
      .prepare("UPDATE posts SET lease_owner=NULL,lease_until=NULL WHERE id=?")
      .bind(id),
  ]);
  assert.equal(guarded.latest()?.status, "ambiguous");
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM operation_guards"))!.n,
    0,
  );
});

test("unknown/raw statements and unsupported cross-call changes semantics fail closed before writes", async (t) => {
  fixedClock(t);
  const { env, db } = configured();
  const id = await seed(env);
  const guarded = guardedRehearsalBinding(env, id, "quota", Date.now()),
    binding = guarded.binding;
  const before = snapshot(db);
  await assert.rejects(() =>
    binding.batch([env.DB.prepare("UPDATE posts SET last_error='untracked'")]),
  );
  await assert.rejects(() =>
    binding
      .prepare(
        "INSERT INTO events SELECT 'bad','now','alert',NULL,'bad' WHERE changes()>0",
      )
      .run(),
  );
  await assert.rejects(() =>
    binding.batch([
      binding.prepare("SELECT 1"),
      binding.prepare("SELECT changes()"),
    ]),
  );
  await assert.rejects(() => binding.prepare("SELECT 1").raw());
  await assert.rejects(() => binding.exec("DELETE FROM posts"));
  assert.equal(guarded.statistics().nativeBatches, 0);
  assert.equal(snapshot(db), before);
});

test("preceding original mutation preserves changes() dedup semantics despite fixture guard writes", async (t) => {
  fixedClock(t);
  const { env } = configured();
  const id = await seed(env);
  const binding = guardedRehearsalBinding(env, id, "quota", Date.now()).binding;
  await binding.batch([
    binding.prepare("UPDATE settings SET value=value WHERE id=-1"),
    binding.prepare(
      "INSERT INTO events SELECT 'synthetic-false-alert','now','alert',NULL,'false-alert' WHERE changes()>0",
    ),
  ]);
  assert.equal((await one<any>(env, "SELECT count(*) n FROM events"))!.n, 0);
  await binding.batch([
    binding.prepare("UPDATE settings SET value=value WHERE id=1"),
    binding.prepare(
      "INSERT INTO events SELECT 'synthetic-true-alert','now','alert',NULL,'true-alert' WHERE changes()>0",
    ),
  ]);
  assert.equal((await one<any>(env, "SELECT count(*) n FROM events"))!.n, 1);
});

test("failed publish ACK audit rolls back and never yields committing-phase proof or HTTP success", async (t) => {
  fixedClock(t);
  const { env, db } = configured();
  const id = await seed(env);
  for (const phase of ["quota", "create", "ready"]) {
    env.REHEARSAL_PHASE = phase;
    await run(env, "UPDATE posts SET next_attempt_at='' WHERE id=?", id);
    const response = await fixture.fetch(probe(env), env);
    assert.ok(response.status >= 201 && response.status <= 203);
  }
  env.REHEARSAL_PHASE = "publish";
  await run(env, "UPDATE posts SET next_attempt_at='' WHERE id=?", id);
  db.exec(
    "CREATE TRIGGER synthetic_ack_audit_failure BEFORE INSERT ON events WHEN NEW.kind='meta_api' AND NEW.code='threads_publish:200' BEGIN SELECT RAISE(FAIL,'synthetic_audit_failure'); END",
  );
  const r = await fixture.fetch(probe(env), env);
  assert.equal(r.status, 500);
  const p = await one<any>(
    env,
    "SELECT status,remote_id FROM posts WHERE id=?",
    id,
  );
  assert.deepEqual(p, { status: "ambiguous", remote_id: null });
  assert.equal(
    (await one<any>(
      env,
      "SELECT count(*) n FROM events WHERE kind='published'",
    ))!.n,
    0,
  );
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM publication_slots"))!.n,
    1,
  );
  assert.equal(
    JSON.parse((await one<any>(env, "SELECT value FROM settings"))!.value)
      .pause,
    true,
  );
});

test("phase proof is from the atomic checkpoint plus new audit commit, never a later usage observation", async (t) => {
  fixedClock(t);
  for (const atomic of [true, false]) {
    const { env } = configured();
    const id = await seed(env);
    const guarded = guardedRehearsalBinding(env, id, "quota", Date.now()),
      binding = guarded.binding;
    await binding.prepare("SELECT 1 n").first();
    const checkpoint = binding
      .prepare("INSERT INTO meta_quota VALUES(?,?,?,?,?)")
      .bind(SYNTHETIC_ACCOUNT, 0, 0, 250, new Date().toISOString());
    const audit = binding
      .prepare(
        "INSERT INTO events VALUES('synthetic-proof-audit',?,'meta_api',NULL,'threads_publishing_limit:200')",
      )
      .bind(new Date().toISOString());
    if (atomic) await binding.batch([checkpoint, audit]);
    else {
      await checkpoint.run();
      await audit.run();
    }
    const proof = guarded.proof();
    assert.equal(!!proof, atomic);
    if (atomic) assert.equal(proof?.batchNumber, 2);
    await binding
      .prepare(
        "INSERT INTO usage_daily(day,invocations,db_reads,db_writes) VALUES('2026-12-04',1,0,0)",
      )
      .run();
    assert.equal(guarded.proof(), proof);
    assert.ok(guarded.statistics().nativeBatches > (proof?.batchNumber ?? 0));
  }
});

test("optional deployment nonce rejects malformed config and stale or missing headers before any DB access", async () => {
  const { env } = configured();
  let accesses = 0;
  env.DB = {
    prepare() {
      accesses++;
      throw Error("must not access DB");
    },
    batch() {
      accesses++;
      throw Error("must not access DB");
    },
  } as any;
  for (const invalid of ["", "a".repeat(31), "a".repeat(33), "g".repeat(32)]) {
    env.REHEARSAL_RUN_NONCE = invalid;
    const r = await fixture.fetch(probe(env), env);
    assert.equal(r.status, 403);
    assert.equal(
      ((await r.json()) as any).error,
      "synthetic_isolation_required",
    );
  }
  env.REHEARSAL_RUN_NONCE = "a".repeat(32);
  for (const header of [null, "b".repeat(32)]) {
    const request = probe(env),
      headers = new Headers(request.headers);
    if (header === null) headers.delete("x-rehearsal-run-nonce");
    else headers.set("x-rehearsal-run-nonce", header);
    const r = await fixture.fetch(new Request(request, { headers }), env);
    assert.equal(r.status, 409);
    assert.equal(((await r.json()) as any).error, "version_propagating");
  }
  assert.equal(accesses, 0);
});
