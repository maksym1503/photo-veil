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
