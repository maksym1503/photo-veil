import { test } from "node:test";
import assert from "node:assert/strict";
import { environment } from "./helpers";
import { one, run } from "../src/types";
import { seal, contentHash, revisionHash } from "../src/security";
import durable, {
  SyntheticRehearsalRunner,
  type DurableRehearsalEnv,
} from "./workerd/durable-rehearsal";
import originalFixture, {
  SYNTHETIC_ACCOUNT,
  SYNTHETIC_TOKEN,
  SYNTHETIC_KEY,
} from "./workerd/live-rehearsal";
const origin = "https://vail-cpu-rehearsal-a1b2c3d4.fixture.workers.dev";
function setup() {
  const { env, db } = environment();
  return {
    db,
    env: Object.assign(env, {
      REHEARSAL: "synthetic-only",
      REHEARSAL_DB_NAME: "vail-cpu-rehearsal-a1b2c3d4",
      REHEARSAL_PHASE: "quota",
      REHEARSAL_RUN_NONCE: "a".repeat(32),
      PUBLIC_ORIGIN: origin,
      EXPECTED_THREADS_USER_ID: SYNTHETIC_ACCOUNT,
      TOKEN_ENCRYPTION_KEY: SYNTHETIC_KEY,
      MODE: "LIVE",
      LIVE_PUBLISHING: "true",
      OWNER_LIVE_APPROVAL: "synthetic-only",
      ZERO_COST: "true",
      LIVE_CANARY_ACCEPTED: "true",
    }) as DurableRehearsalEnv,
  };
}
function probe(
  env: DurableRehearsalEnv,
  path = "/probe",
  headers: Record<string, string> = {},
  method = "POST",
  body?: string,
) {
  return new Request(origin + path, {
    method,
    headers: {
      Authorization: "Bearer " + env.ADMIN_TOKEN,
      "x-rehearsal-phase": env.REHEARSAL_PHASE!,
      "x-rehearsal-run-nonce": env.REHEARSAL_RUN_NONCE!,
      ...headers,
    },
    body,
  });
}
function recordingBinding(
  env: DurableRehearsalEnv,
  response: (request: Request) => Promise<Response> = async () =>
    Response.json({ syntheticOnly: true }),
) {
  const names: string[] = [],
    requests: Request[] = [],
    id = { synthetic: true };
  let gets = 0;
  env.INTERNAL_RUNNER = {
    idFromName(name: string) {
      names.push(name);
      return id;
    },
    get(value: any) {
      assert.equal(value, id);
      gets++;
      return {
        fetch: async (req: Request) => {
          requests.push(req);
          return response(req);
        },
      };
    },
  } as unknown as DurableObjectNamespace;
  return { names, requests, gets: () => gets };
}

test("unauthorized, malformed/stale config and nonce fail before namespace invocation", async () => {
  const patches: any[] = [
    { REHEARSAL: "production" },
    { REHEARSAL_DB_NAME: "real-db" },
    { PUBLIC_ORIGIN: "https://real.invalid" },
    { EXPECTED_THREADS_USER_ID: "other-account" },
    { TOKEN_ENCRYPTION_KEY: "other-key" },
    { THREADS_APP_SECRET: "forbidden" },
    { CF_ANALYTICS_TOKEN: "forbidden" },
    { OPENAI_API_KEY: "forbidden" },
    { ALERT_WEBHOOK_URL: "https://forbidden.invalid" },
    { MODE: "REVIEW" },
    { ZERO_COST: "false" },
    { REHEARSAL_RUN_NONCE: undefined },
    { REHEARSAL_RUN_NONCE: "g".repeat(32) },
    { REHEARSAL_PHASE: "arbitrary" },
  ];
  for (const patch of patches) {
    const { env } = setup();
    Object.assign(env, patch);
    const calls = recordingBinding(env);
    env.DB = {
      prepare() {
        throw Error("no DB access");
      },
    } as any;
    assert.equal((await durable.fetch(probe(env), env)).status, 403);
    assert.equal(calls.names.length, 0);
  }
  const { env } = setup();
  const calls = recordingBinding(env);
  const headerCases: Record<string, string>[] = [
    { Authorization: "Bearer invalid" },
    { "x-rehearsal-phase": "attacker-phase" },
    { "x-rehearsal-run-nonce": "b".repeat(32) },
  ];
  for (const headers of headerCases) {
    const r = await durable.fetch(probe(env, "/probe", headers), env);
    assert.equal(
      r.status,
      "Authorization" in headers
        ? 401
        : "x-rehearsal-phase" in headers
          ? 403
          : 409,
    );
  }
  assert.equal(calls.gets(), 0);
});

test("only fixed singleton and canonical probe operation are forwarded; attacker routes/IDs/body cannot pass through", async () => {
  const { env } = setup();
  const calls = recordingBinding(env);
  for (const path of [
    "/actor/attacker",
    "/probe?actor=attacker",
    "/probe#attacker",
    "/%70robe",
    "/health",
  ])
    assert.equal((await durable.fetch(probe(env, path), env)).status, 404);
  assert.equal(
    (await durable.fetch(probe(env, "/probe", {}, "GET"), env)).status,
    404,
  );
  assert.equal(calls.gets(), 0);
  const r = await durable.fetch(
    probe(
      env,
      "/probe",
      { "x-runner-id": "attacker", "x-extra-secret": "do-not-forward" },
      "POST",
      '{"id":"attacker","path":"/publish"}',
    ),
    env,
  );
  assert.equal(r.status, 200);
  assert.deepEqual(calls.names, ["synthetic-only-singleton"]);
  const request = calls.requests[0];
  assert.equal(request.url, "https://synthetic-runner.invalid/probe");
  assert.equal(request.method, "POST");
  assert.equal(await request.text(), "");
  const headerNames: string[] = [];
  request.headers.forEach((_value, name) => headerNames.push(name));
  assert.deepEqual(headerNames.sort(), [
    "authorization",
    "x-rehearsal-phase",
    "x-rehearsal-run-nonce",
  ]);
});

test("absent/invalid binding and stub errors fail closed without retries", async () => {
  for (const binding of [
    undefined,
    {},
    {
      idFromName() {
        throw Error("synthetic failure");
      },
      get() {},
    },
    {
      idFromName() {
        return {};
      },
      get() {
        return {};
      },
    },
  ]) {
    const { env } = setup();
    env.INTERNAL_RUNNER = binding as any;
    assert.equal((await durable.fetch(probe(env), env)).status, 503);
  }
  const { env } = setup();
  let calls = 0;
  recordingBinding(env, async () => {
    calls++;
    throw Error("synthetic stub failure");
  });
  assert.equal((await durable.fetch(probe(env), env)).status, 503);
  assert.equal(calls, 1);
});

test("class delegation independently retains fixture auth, nonce, provider-secret and D1 isolation gates", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2026-12-05T12:12:00Z"),
  });
  const { env } = setup();
  let reads = 0;
  env.DB = {
    prepare() {
      reads++;
      throw Error("synthetic DB unavailable");
    },
  } as any;
  const state = new Proxy(
    {},
    {
      get() {
        throw Error("DO state/storage must not be used");
      },
    },
  ) as DurableObjectState;
  const runner = new SyntheticRehearsalRunner(state, env);
  assert.equal(
    (
      await runner.fetch(
        probe(env, "/probe", { Authorization: "Bearer wrong" }),
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await runner.fetch(
        probe(env, "/probe", { "x-rehearsal-run-nonce": "b".repeat(32) }),
      )
    ).status,
    409,
  );
  env.THREADS_APP_SECRET = "forbidden";
  assert.equal((await runner.fetch(probe(env))).status, 403);
  assert.equal(reads, 0);
  env.THREADS_APP_SECRET = undefined;
  assert.equal((await runner.fetch(probe(env))).status, 500);
  assert.ok(reads > 0);
});

test("default singleton delegation executes original synthetic tick and preserves atomic quota proof and meter", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2026-12-05T12:12:00Z"),
  });
  const { env, db } = setup();
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.pause',json('false'),'$.dailyVolume',3,'$.linkTarget',1,'$.monthlyBudgetMicros',0,'$.autoGenerate',json('false'))",
  );
  await run(
    env,
    "UPDATE account_context SET account_id=?,generation=0,reviewed=1",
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
  for (let i = 0; i < 98; i++)
    await run(
      env,
      "INSERT INTO posts(id,text,category,topic,scheduled_at,content_hash,account_id) VALUES(?,?,'everyday','synthetic',?,?,?)",
      "synthetic-history-" + String(i).padStart(3, "0"),
      `Synthetic history ${i} paper label mirror`,
      new Date(Date.now() + 86400000 + i * 60000).toISOString(),
      "synthetic-hash-" + i,
      SYNTHETIC_ACCOUNT,
    );
  const p = {
    id: "synthetic-cpu-text",
    text: "Before sharing a kitchen photo, move paperwork off the counter.",
    scheduled_at: new Date(Date.now() - 60000).toISOString(),
    media_json: "[]",
    campaign_link: null,
    account_id: SYNTHETIC_ACCOUNT,
  };
  await run(
    env,
    "INSERT INTO posts(id,text,category,topic,scheduled_at,media_json,content_hash,approved_hash,account_id,status) VALUES(?,?,'everyday','synthetic',?,?,?,?,?,'approved')",
    p.id,
    p.text,
    p.scheduled_at,
    p.media_json,
    await contentHash(p.text),
    await revisionHash(p),
    p.account_id,
  );
  const before = db.prepare("SELECT count(*) n FROM posts").get() as any;
  assert.equal(before.n, 99);
  const runner = new SyntheticRehearsalRunner(
    new Proxy(
      {},
      {
        get() {
          throw Error("no DO storage");
        },
      },
    ) as DurableObjectState,
    env,
  );
  const calls = recordingBinding(env, (req) => runner.fetch(req));
  await run(
    env,
    "UPDATE provider_health SET checked_at=?,valid=1,incidents_json='[]',max_p99_ms=1,errors=0,sample_count=1 WHERE id=1",
    new Date().toISOString(),
  );
  const beforeWrongPhase = JSON.stringify(
    [
      "posts",
      "events",
      "locks",
      "usage_daily",
      "operation_guards",
      "meta_quota",
    ].map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()),
  );
  const wrongPhase = await durable.fetch(
    probe(env, "/probe", { "x-rehearsal-phase": "create" }),
    env,
  );
  assert.equal(wrongPhase.status, 409);
  assert.equal(
    ((await wrongPhase.json()) as any).error,
    "synthetic_data_required",
  );
  assert.equal(
    JSON.stringify(
      [
        "posts",
        "events",
        "locks",
        "usage_daily",
        "operation_guards",
        "meta_quota",
      ].map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()),
    ),
    beforeWrongPhase,
  );
  const response = await durable.fetch(probe(env), env),
    body = (await response.json()) as any;
  assert.equal(response.status, 201);
  assert.equal(body.proof.committedPhase, true);
  assert.equal(body.proof.audit, true);
  assert.equal(body.quotaFresh, true);
  assert.equal(body.ncalls, 1);
  assert.deepEqual(calls.names, [
    "synthetic-only-singleton",
    "synthetic-only-singleton",
  ]);
  assert.equal(
    (await one<any>(env, "SELECT invocations FROM usage_daily"))!.invocations,
    1,
  );
  for (const [phase, expected] of [
    ["create", 202],
    ["ready", 203],
    ["publish", 200],
  ] as const) {
    await run(env, "UPDATE posts SET next_attempt_at='' WHERE id=?", p.id);
    const response = await durable.fetch(
      probe(env, "/probe", { "x-rehearsal-phase": phase }),
      env,
    );
    const body = (await response.json()) as any;
    assert.equal(response.status, expected, JSON.stringify(body));
    assert.equal(body.proof.committedPhase, true);
    assert.equal(body.calls[0].route, phase);
    assert.equal(env.REHEARSAL_PHASE, "quota");
  }
  assert.equal(
    (await one<any>(env, "SELECT invocations FROM usage_daily"))!.invocations,
    4,
  );
  assert.equal(
    (await one<any>(env, "SELECT remote_id FROM posts WHERE id=?", p.id))!
      .remote_id,
    "bench-remote",
  );
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM publication_slots"))!.n,
    1,
  );
});

test("all eight allowlisted request phases route under one fixed deployment nonce without env-phase matching", async () => {
  const { env } = setup();
  env.REHEARSAL_PHASE = "unused-deployment-default";
  const calls = recordingBinding(env);
  for (const phase of [
    "quota",
    "create",
    "ready",
    "publish",
    "image-quota",
    "image-create",
    "image-ready",
    "image-publish",
  ]) {
    assert.equal(
      (
        await durable.fetch(
          probe(env, "/probe", { "x-rehearsal-phase": phase }),
          env,
        )
      ).status,
      200,
    );
    assert.equal(
      calls.requests.at(-1)?.headers.get("x-rehearsal-phase"),
      phase,
    );
    assert.equal(
      calls.requests.at(-1)?.headers.get("x-rehearsal-run-nonce"),
      env.REHEARSAL_RUN_NONCE,
    );
  }
  assert.equal(calls.gets(), 8);
  assert.ok(calls.names.every((name) => name === "synthetic-only-singleton"));
  assert.equal(env.REHEARSAL_PHASE, "unused-deployment-default");
});

test("actor rejects invalid phase independently before fixture or DB access", async (t) => {
  const { env } = setup();
  let calls = 0;
  env.DB = {
    prepare() {
      throw Error("must not access DB");
    },
  } as any;
  t.mock.method(originalFixture, "fetch", async () => {
    calls++;
    return Response.json({});
  });
  const runner = new SyntheticRehearsalRunner({} as DurableObjectState, env);
  assert.equal(
    (
      await runner.fetch(
        probe(env, "/probe", { "x-rehearsal-phase": "attacker-phase" }),
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await runner.fetch(
        probe(env, "/probe", { "x-rehearsal-run-nonce": "b".repeat(32) }),
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await runner.fetch(
        probe(env, "/probe", { Authorization: "Bearer invalid" }),
      )
    ).status,
    401,
  );
  assert.equal(calls, 0);
});

test("concurrent actor phases use separate immutable env copies without shared-env phase races", async (t) => {
  const { env } = setup();
  env.REHEARSAL_PHASE = "unused-deployment-default";
  const snapshots: DurableRehearsalEnv[] = [];
  let releaseFirst!: () => void;
  const bothEntered = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  t.mock.method(
    originalFixture,
    "fetch",
    async (req: Request, snapshot: DurableRehearsalEnv) => {
      snapshots.push(snapshot);
      if (snapshot.REHEARSAL_PHASE === "quota") await bothEntered;
      else releaseFirst();
      assert.equal(
        snapshot.REHEARSAL_PHASE,
        req.headers.get("x-rehearsal-phase"),
      );
      return Response.json({ phase: snapshot.REHEARSAL_PHASE });
    },
  );
  const frozen = Object.freeze(env),
    runner = new SyntheticRehearsalRunner({} as DurableObjectState, frozen);
  const [a, b] = await Promise.all([
    runner.fetch(probe(frozen, "/probe", { "x-rehearsal-phase": "quota" })),
    runner.fetch(
      probe(frozen, "/probe", { "x-rehearsal-phase": "image-publish" }),
    ),
  ]);
  assert.deepEqual(await a.json(), { phase: "quota" });
  assert.deepEqual(await b.json(), { phase: "image-publish" });
  assert.equal(frozen.REHEARSAL_PHASE, "unused-deployment-default");
  assert.equal(snapshots.length, 2);
  assert.notEqual(snapshots[0], snapshots[1]);
  assert.notEqual(snapshots[0], frozen);
  assert.notEqual(snapshots[1], frozen);
});
