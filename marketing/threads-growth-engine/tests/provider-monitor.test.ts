import { test } from "node:test";
import assert from "node:assert/strict";
import { environment } from "./helpers";
import { run, one, settings, Fault } from "../src/types";
import {
  monitorProvider,
  assertProviderHealthy,
  ProviderMonitorEnv,
  ProviderHealth,
} from "../src/provider-monitor";
function setup() {
  const { env, db } = environment();
  const configured = Object.assign(env, {
    MODE: "LIVE",
    CF_ANALYTICS_TOKEN: "mock-only-analytics-token-never-record",
    CF_ACCOUNT_ID: "a".repeat(32),
    CF_WORKER_NAME: "test-worker",
    CF_MONITOR_START: new Date(Date.now() - 20 * 60000).toISOString(),
    LIVE_CANARY_POST_ID: "canary",
  });
  return { env: configured as ProviderMonitorEnv, db };
}
function account() {
  return {
    worker: [
      {
        dimensions: {
          datetime: new Date(Date.now() - 1000).toISOString(),
          eventType: "cron",
          status: "success",
          httpResponseStatus: 0,
        },
        quantiles: { cpuTimeP99: 5000 },
        sum: { requests: 3, errors: 0 },
      },
    ],
    accountWorkers: [{ sum: { requests: 100 } }],
    d1: [{ sum: { rowsRead: 1000, rowsWritten: 20 } }],
    storage: [] as any[],
  };
}
const response = (a: any) =>
  Response.json({ data: { viewer: { accounts: [a] } }, errors: null });
const fetcher = (a: any) => (async () => response(a)) as typeof fetch;
const incidents = (h: ProviderHealth) =>
  JSON.parse(h.incidents_json) as string[];
const diagnostics = (h: ProviderHealth) =>
  JSON.parse(h.diagnostics_json) as string[];
const rejects = (f: () => Promise<unknown>, code: string) =>
  assert.rejects(f, (e: any) => e.code === code);
async function unpause(env: ProviderMonitorEnv) {
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.pause',json('false')) WHERE id=1",
  );
}
async function clock(at: string, fn: () => Promise<void>) {
  const original = Date.now;
  Date.now = () => Date.parse(at);
  try {
    await fn();
  } finally {
    Date.now = original;
  }
}

test("one official unbound GraphQL request scopes worker/window and measures actual microseconds", async () => {
  const { env } = setup();
  const a = account();
  let calls = 0;
  const send = async function (this: unknown, input: any, init: any) {
    calls++;
    assert.equal(this, undefined);
    assert.equal(input, "https://api.cloudflare.com/client/v4/graphql");
    assert.equal(init.method, "POST");
    assert.equal(init.redirect, "manual");
    assert.equal(
      init.headers.Authorization,
      "Bearer " + env.CF_ANALYTICS_TOKEN,
    );
    assert.ok(init.signal instanceof AbortSignal);
    const q = JSON.parse(init.body).query;
    assert.match(q, /workersInvocationsAdaptive\(limit:1000/);
    assert.match(q, /scriptName:"test-worker"/);
    assert.ok(q.includes(env.CF_MONITOR_START!));
    assert.match(q, /accountWorkers: workersInvocationsAdaptive\(limit:1/);
    assert.match(q, /d1StorageAdaptiveGroups\(limit:11/);
    assert.ok(!q.includes(env.CF_ANALYTICS_TOKEN!));
    return response(a);
  } as typeof fetch;
  const h = await monitorProvider(env, false, send);
  assert.equal(calls, 1);
  assert.equal(h.valid, 1);
  assert.equal(h.max_p99_ms, 5);
  assert.equal(h.last_observed_p99_ms, 5);
  assert.equal(h.sample_count, 1);
  assert.equal(h.observed_requests, 3);
  assert.equal(h.workers_requests, 100);
  assert.equal(h.d1_rows_read, 1000);
  assert.equal(h.errors, 0);
  assert.equal(h.storage_bytes, null);
  assert.deepEqual(JSON.parse(h.event_types_json), { cron: 3 });
  assert.deepEqual(incidents(h), []);
  await assertProviderHealthy(env, "canary");
  assert.equal(
    (await settings(env)).pause,
    true,
    "monitor must never auto-resume",
  );
});

test("CPU above10ms pauses, blocks and deduplicates fixed alerts", async () => {
  const { env } = setup();
  await unpause(env);
  const a = account();
  a.worker[0].quantiles.cpuTimeP99 = 10001;
  const h = await monitorProvider(env, false, fetcher(a));
  assert.ok(incidents(h).includes("provider_cpu_limit"));
  assert.equal(h.max_p99_ms, 10.001);
  assert.equal((await settings(env)).pause, true);
  await rejects(
    () => assertProviderHealthy(env, "canary"),
    "provider_cpu_limit",
  );
  await monitorProvider(env, true, fetcher(a));
  assert.equal(
    (await one<any>(
      env,
      "SELECT count(*) n FROM events WHERE code='provider_cpu_limit'",
    ))!.n,
    1,
  );
});

test("exceededCPU and this-worker errors stop publishing; canceled alone does not", async () => {
  for (const kind of ["exceededCpu", "errors", "canceled"]) {
    const { env } = setup();
    const a = account();
    if (kind === "errors") a.worker[0].sum.errors = 1;
    else a.worker[0].dimensions.status = kind;
    const h = await monitorProvider(env, false, fetcher(a));
    if (kind === "exceededCpu")
      assert.ok(incidents(h).includes("provider_cpu_exceeded"));
    else if (kind === "errors")
      assert.ok(incidents(h).includes("provider_worker_errors"));
    else assert.deepEqual(incidents(h), []);
  }
});

test("all requested quota boundaries and ten-database scope fail closed", async () => {
  const cases: [string, (a: any) => void][] = [
    [
      "provider_request_headroom",
      (a) => (a.accountWorkers[0].sum.requests = 80000),
    ],
    ["provider_d1_read_headroom", (a) => (a.d1[0].sum.rowsRead = 4000000)],
    ["provider_d1_write_headroom", (a) => (a.d1[0].sum.rowsWritten = 80000)],
    [
      "provider_d1_database_storage_headroom",
      (a) =>
        (a.storage = [
          {
            dimensions: { databaseId: "db-one" },
            max: { databaseSizeBytes: 400000000 },
          },
        ]),
    ],
    [
      "provider_d1_account_storage_headroom",
      (a) =>
        (a.storage = Array.from({ length: 10 }, (_, i) => ({
          dimensions: { databaseId: "db-" + i },
          max: { databaseSizeBytes: 400000000 },
        }))),
    ],
    [
      "provider_d1_database_limit",
      (a) =>
        (a.storage = Array.from({ length: 11 }, (_, i) => ({
          dimensions: { databaseId: "db-" + i },
          max: { databaseSizeBytes: 100 },
        }))),
    ],
  ];
  for (const [code, change] of cases) {
    const { env } = setup();
    await unpause(env);
    const a = account();
    change(a);
    const h = await monitorProvider(env, false, fetcher(a));
    assert.ok(incidents(h).includes(code), code);
    assert.equal((await settings(env)).pause, true);
  }
});

test("storage takes the maximum per database rather than adding repeated samples", async () => {
  const { env } = setup();
  const a = account();
  a.storage = [
    {
      dimensions: { databaseId: "db-one" },
      max: { databaseSizeBytes: 10000000 },
    },
    {
      dimensions: { databaseId: "db-one" },
      max: { databaseSizeBytes: 20000000 },
    },
    {
      dimensions: { databaseId: "db-two" },
      max: { databaseSizeBytes: 30000000 },
    },
  ];
  const h = await monitorProvider(env, false, fetcher(a));
  assert.equal(h.storage_bytes, 50000000);
  assert.equal(h.max_database_bytes, 30000000);
  assert.equal(h.storage_databases, 2);
  assert.ok(!JSON.stringify(h).includes("db-one"));
});

test("empty valid interval is no observations, retains CPU and does not invent zero metrics", async () => {
  const { env } = setup();
  const first = await monitorProvider(env, false, fetcher(account()));
  const a = account();
  a.worker = [];
  const next = await monitorProvider(env, true, fetcher(a));
  assert.equal(next.valid, 1);
  assert.equal(next.observation_state, "no_observations");
  assert.equal(next.sample_count, 0);
  assert.equal(next.max_p99_ms, null);
  assert.equal(next.errors, null);
  assert.equal(next.observed_requests, null);
  assert.equal(next.last_observed_p99_ms, 5);
  assert.equal(next.last_sample_at, first.last_sample_at);
  assert.equal(next.storage_bytes, null);
  assert.ok(diagnostics(next).includes("provider_storage_unavailable"));
  assert.deepEqual(incidents(next), []);
  await assertProviderHealthy(env, "canary");
  const bad = account();
  bad.worker[0].quantiles.cpuTimeP99 = 12000;
  await monitorProvider(env, true, fetcher(bad));
  const quiet = await monitorProvider(env, true, fetcher(a));
  assert.ok(incidents(quiet).includes("provider_cpu_limit"));
  assert.equal(quiet.last_observed_p99_ms, 12);
});

test("empty account quotas block except explicit first20minutes UTC ingestion grace", async () => {
  for (const [at, grace] of [
    ["2026-12-04T00:10:00Z", true],
    ["2026-12-04T00:20:00Z", false],
    ["2026-12-04T12:00:00Z", false],
  ] as const) {
    await clock(at, async () => {
      const { env } = setup();
      const a = account();
      a.accountWorkers = [];
      a.d1 = [];
      const h = await monitorProvider(env, false, fetcher(a));
      assert.equal(h.workers_requests, null);
      assert.equal(h.d1_rows_read, null);
      assert.equal(h.d1_rows_written, null);
      assert.equal(diagnostics(h).includes("quota_period_start_grace"), grace);
      assert.equal(
        incidents(h).includes("provider_quotas_unavailable"),
        !grace,
      );
    });
  }
});

test("invalid credentials, GraphQL errors and malformed datasets persist only fixed diagnostics", async () => {
  const cases: [string, typeof fetch][] = [
    [
      "provider_monitor_credentials",
      (async () =>
        new Response("private-token-do-not-log", {
          status: 403,
        })) as typeof fetch,
    ],
    [
      "provider_monitor_graphql",
      (async () =>
        Response.json({
          errors: [{ message: "private-token-do-not-log" }],
          data: null,
        })) as typeof fetch,
    ],
    [
      "provider_monitor_malformed",
      fetcher({ ...account(), d1: [{ sum: { rowsWritten: 1 } }] }),
    ],
    [
      "provider_monitor_malformed",
      fetcher({
        ...account(),
        worker: [
          { ...account().worker[0], unexpected: "private-token-do-not-log" },
        ],
      }),
    ],
    [
      "provider_monitor_malformed",
      (async () => new Response("private-token-do-not-log")) as typeof fetch,
    ],
    [
      "provider_monitor_unavailable",
      (async () => {
        throw new Fault("private-token-do-not-log", 503);
      }) as typeof fetch,
    ],
  ];
  for (const [code, send] of cases) {
    const { env } = setup();
    const h = await monitorProvider(env, false, send);
    assert.equal(h.valid, 0);
    assert.deepEqual(incidents(h), [code]);
    assert.equal(h.workers_requests, null);
    assert.ok(!JSON.stringify(h).includes("private-token-do-not-log"));
    assert.ok(!JSON.stringify(h).includes(env.CF_ANALYTICS_TOKEN!));
    await rejects(() => assertProviderHealthy(env, "canary"), code);
    assert.equal(
      (await one<any>(env, "SELECT count(*) n FROM events WHERE code=?", code))!
        .n,
      1,
      "monitor and publish guard must deduplicate the same underlying cause",
    );
  }
});

test("missing config blocks without network calls and data fields cannot silently become zero", async () => {
  const { env } = setup();
  delete env.CF_ANALYTICS_TOKEN;
  let called = false;
  const h = await monitorProvider(env, false, (async () => {
    called = true;
    return response(account());
  }) as typeof fetch);
  assert.equal(called, false);
  assert.equal(h.valid, 0);
  assert.deepEqual(incidents(h), ["provider_monitor_unconfigured"]);
  assert.equal(h.workers_requests, null);
});

test("bounded cadence skips15minutes, force permits one check and overlapping force is leased", async () => {
  const { env } = setup();
  let calls = 0;
  const send = (async () => {
    calls++;
    return response(account());
  }) as typeof fetch;
  await monitorProvider(env, false, send);
  await monitorProvider(env, false, send);
  assert.equal(calls, 1);
  await monitorProvider(env, true, send);
  assert.equal(calls, 2);
  const fresh = setup().env;
  let release!: () => void, started!: () => void;
  const begin = new Promise<void>((r) => (started = r)),
    gate = new Promise<void>((r) => (release = r));
  let concurrentCalls = 0;
  const blocked = (async () => {
    concurrentCalls++;
    started();
    await gate;
    return response(account());
  }) as typeof fetch;
  const first = monitorProvider(fresh, false, blocked);
  await begin;
  await monitorProvider(fresh, true, blocked);
  assert.equal(concurrentCalls, 1);
  release();
  await first;
});

test("stale or malformed stored health and REVIEW mode block without granting authority", async () => {
  const { env } = setup();
  await monitorProvider(env, false, fetcher(account()));
  await run(
    env,
    "UPDATE provider_health SET checked_at=? WHERE id=1",
    new Date(Date.now() - 21 * 60000).toISOString(),
  );
  await rejects(
    () => assertProviderHealthy(env, "canary"),
    "provider_health_stale",
  );
  await monitorProvider(env, true, fetcher(account()));
  await run(
    env,
    "UPDATE provider_health SET incidents_json='[\"private-token-do-not-log\"]' WHERE id=1",
  );
  await rejects(
    () => assertProviderHealthy(env, "canary"),
    "provider_health_unavailable",
  );
  env.MODE = "REVIEW";
  await monitorProvider(env, true, fetcher(account()));
  await rejects(
    () => assertProviderHealthy(env, "canary"),
    "provider_live_mode_required",
  );
  assert.ok(
    !((await settings(env)) as any).pauseReason.includes("private-token"),
  );
});

test("only the configured canary is permitted until exact acceptance flag is true", async () => {
  const { env } = setup();
  await monitorProvider(env, false, fetcher(account()));
  await assertProviderHealthy(env, "canary");
  await rejects(
    () => assertProviderHealthy(env, "other"),
    "provider_canary_required",
  );
  env.LIVE_CANARY_ACCEPTED = "TRUE";
  await rejects(
    () => assertProviderHealthy(env, "other"),
    "provider_canary_required",
  );
  env.LIVE_CANARY_ACCEPTED = "true";
  await assertProviderHealthy(env, "other");
  assert.equal(
    (await settings(env)).pause,
    true,
    "a healthy gate never resumes automation",
  );
});

test("bounded groups stop incomplete telemetry and retain no raw provider response", async () => {
  const { env } = setup();
  const a = account();
  a.worker = Array.from({ length: 1000 }, () => account().worker[0]);
  const h = await monitorProvider(env, false, fetcher(a));
  assert.equal(h.sample_count, 1000);
  assert.ok(incidents(h).includes("provider_samples_truncated"));
  assert.ok(h.statuses_json.length < 100);
  assert.ok(!JSON.stringify(h).includes("Authorization"));
});

test("manual redirect is rejected before body access with one outbound request and no bearer forwarding", async () => {
  const { env } = setup();
  let calls = 0,
    bodyRead = false;
  const send = (async (_input: any, init: any) => {
    calls++;
    assert.equal(init.redirect, "manual");
    const r = new Response("private-token-do-not-log", {
      status: 302,
      headers: {
        Location: "https://untrusted.invalid/?token=private-token-do-not-log",
      },
    });
    r.text = async () => {
      bodyRead = true;
      throw new Error("private-token-do-not-log");
    };
    return r;
  }) as typeof fetch;
  const h = await monitorProvider(env, false, send);
  assert.equal(calls, 1);
  assert.equal(bodyRead, false);
  assert.equal(h.valid, 0);
  assert.deepEqual(incidents(h), ["provider_monitor_redirect"]);
  assert.deepEqual(diagnostics(h), [
    "provider_stage_response_status",
    "provider_cause_validated_failure",
  ]);
  assert.equal((await settings(env)).pause, true);
  assert.ok(!JSON.stringify(h).includes("private-token-do-not-log"));
  assert.ok(!JSON.stringify(h).includes("untrusted.invalid"));
});

test("failure phases and cause classes are closed enums without error messages, bodies or tokens", async () => {
  const throwing = (error: unknown) =>
    (async () => {
      throw error;
    }) as typeof fetch;
  const bodyFailure = (async () => {
    const r = new Response("{}");
    r.text = async () => {
      throw new TypeError("private-token-do-not-log");
    };
    return r;
  }) as typeof fetch;
  const cases: [typeof fetch, string, string, string][] = [
    [
      throwing(
        new TypeError("Illegal invocation with private-token-do-not-log"),
      ),
      "fetch",
      "illegal_receiver",
      "provider_monitor_unavailable",
    ],
    [
      throwing(
        new TypeError("Invalid redirect value, private-token-do-not-log"),
      ),
      "fetch",
      "unsupported_redirect_mode",
      "provider_monitor_unavailable",
    ],
    [
      throwing(new TypeError("Network failure private-token-do-not-log")),
      "fetch",
      "network_type_error",
      "provider_monitor_unavailable",
    ],
    [
      throwing(new DOMException("private-token-do-not-log", "TimeoutError")),
      "fetch",
      "timeout",
      "provider_monitor_unavailable",
    ],
    [
      throwing(new Error("private-token-do-not-log")),
      "fetch",
      "runtime_error",
      "provider_monitor_unavailable",
    ],
    [
      throwing("private-token-do-not-log"),
      "fetch",
      "non_error_throw",
      "provider_monitor_unavailable",
    ],
    [
      bodyFailure,
      "response_body",
      "runtime_type_error",
      "provider_monitor_unavailable",
    ],
    [
      (async () => new Response("private-token-do-not-log")) as typeof fetch,
      "json_parse",
      "syntax_error",
      "provider_monitor_malformed",
    ],
    [
      fetcher({ worker: [], accountWorkers: [], d1: [] }),
      "dataset_parse",
      "validated_failure",
      "provider_monitor_malformed",
    ],
  ];
  for (const [send, stage, cause, code] of cases) {
    const { env } = setup();
    const h = await monitorProvider(env, false, send);
    assert.equal(h.valid, 0);
    assert.deepEqual(incidents(h), [code]);
    assert.deepEqual(diagnostics(h), [
      "provider_stage_" + stage,
      "provider_cause_" + cause,
    ]);
    assert.ok(!JSON.stringify(h).includes("private-token-do-not-log"));
    assert.ok(!JSON.stringify(h).includes(env.CF_ANALYTICS_TOKEN!));
  }
});
