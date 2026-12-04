import { Env, Fault, one, run, uuid } from "./types";
import { pauseFor } from "./live-safety";

export interface ProviderMonitorEnv extends Env {
  CF_ANALYTICS_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  CF_WORKER_NAME?: string;
  CF_MONITOR_START?: string;
  LIVE_CANARY_POST_ID?: string;
  LIVE_CANARY_ACCEPTED?: string;
}
export interface ProviderHealth {
  id: number;
  attempted_at: string | null;
  checked_at: string | null;
  window_start: string | null;
  window_end: string | null;
  account_day: string | null;
  valid: number;
  observation_state: "unavailable" | "no_observations" | "observed";
  sample_count: number;
  observed_requests: number | null;
  max_p99_ms: number | null;
  errors: number | null;
  statuses_json: string;
  event_types_json: string;
  last_sample_at: string | null;
  last_observed_p99_ms: number | null;
  workers_requests: number | null;
  d1_rows_read: number | null;
  d1_rows_written: number | null;
  storage_bytes: number | null;
  max_database_bytes: number | null;
  storage_databases: number | null;
  incidents_json: string;
  diagnostics_json: string;
  lease_owner: string | null;
  lease_until: string | null;
}
const MINUTE = 60000,
  INTERVAL = 15 * MINUTE,
  FRESHNESS = 20 * MINUTE;
const ENDPOINT = "https://api.cloudflare.com/client/v4/graphql";
const MAX_ROWS = 1000,
  MAX_BYTES = 512 * 1024;
const STATES = new Set([
  "success",
  "ok",
  "exception",
  "exceededCpu",
  "exceededMemory",
  "canceled",
  "unknown",
  "responseStreamDisconnected",
  "scriptNotFound",
  "requestDepthExceeded",
]);
const EVENTS = new Set([
  "fetch",
  "scheduled",
  "cron",
  "connectTcp",
  "connectUdp",
  "alarm",
  "queue",
  "email",
  "tail",
  "trace",
  "rpc",
  "jsrpc",
  "websocket",
  "unknown",
]);
const CPU_INCIDENTS = new Set(["provider_cpu_limit", "provider_cpu_exceeded"]);
const CODES = new Set([
  "provider_cpu_limit",
  "provider_cpu_exceeded",
  "provider_worker_errors",
  "provider_samples_truncated",
  "provider_quotas_unavailable",
  "provider_request_headroom",
  "provider_d1_read_headroom",
  "provider_d1_write_headroom",
  "provider_d1_database_limit",
  "provider_d1_account_storage_headroom",
  "provider_d1_database_storage_headroom",
  "provider_monitor_unconfigured",
  "provider_monitor_credentials",
  "provider_monitor_http",
  "provider_monitor_redirect",
  "provider_monitor_response_limit",
  "provider_monitor_malformed",
  "provider_monitor_graphql",
  "provider_monitor_unavailable",
]);
type MonitorPhase =
  | "configuration"
  | "request_prepare"
  | "fetch"
  | "response_status"
  | "response_body"
  | "json_parse"
  | "dataset_parse";
/** Closed enums only: inspect native error signatures but never retain messages or objects. */
function failureCause(error: unknown, phase: MonitorPhase): string {
  try {
    if (error instanceof Error) {
      if (
        /illegal invocation|incorrect.*this|illegal receiver/i.test(
          error.message,
        )
      )
        return "illegal_receiver";
      if (
        /invalid redirect value|redirect.*(?:mode|implemented)/i.test(
          error.message,
        )
      )
        return "unsupported_redirect_mode";
      if (error.name === "AbortError" || error.name === "TimeoutError")
        return "timeout";
      if (error instanceof TypeError)
        return phase === "fetch" ? "network_type_error" : "runtime_type_error";
      if (error instanceof SyntaxError) return "syntax_error";
      if (error instanceof RangeError) return "range_error";
      if (error instanceof Fault && CODES.has(error.code))
        return "validated_failure";
      return "runtime_error";
    }
  } catch {
    /* A hostile thrown object must not break sanitization. */
  }
  return "non_error_throw";
}
function failureCode(error: unknown, phase: MonitorPhase): string {
  try {
    if (error instanceof Fault && CODES.has(error.code)) return error.code;
  } catch {}
  return phase === "json_parse"
    ? "provider_monitor_malformed"
    : "provider_monitor_unavailable";
}
const incidentList = (value: string) => {
  try {
    const v = JSON.parse(value);
    return Array.isArray(v) &&
      v.every((x) => typeof x === "string" && CODES.has(x))
      ? v
      : [];
  } catch {
    return [];
  }
};
const fail = (code = "provider_monitor_malformed"): never => {
  throw new Fault(code, 503);
};
function shape(v: any, keys: string[]) {
  if (
    !v ||
    typeof v !== "object" ||
    Array.isArray(v) ||
    keys.some((k) => !Object.hasOwn(v, k)) ||
    Object.keys(v).some((k) => !keys.includes(k))
  )
    fail();
}
function count(v: any): number {
  if (!Number.isSafeInteger(v) || v < 0) fail();
  return v;
}
function positive(v: any): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) fail();
  return v;
}
function array(v: any, max: number) {
  if (!Array.isArray(v) || v.length > max) fail();
  return v as any[];
}
function iso(v: any): number {
  if (
    typeof v !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(v) ||
    !Number.isFinite(Date.parse(v))
  )
    fail();
  return Date.parse(v);
}
function configuration(env: ProviderMonitorEnv, now: number) {
  if (
    !env.CF_ANALYTICS_TOKEN ||
    env.CF_ANALYTICS_TOKEN.length < 16 ||
    /[\r\n]/.test(env.CF_ANALYTICS_TOKEN) ||
    !env.CF_ACCOUNT_ID ||
    !/^[a-fA-F0-9]{32}$/.test(env.CF_ACCOUNT_ID) ||
    !env.CF_WORKER_NAME ||
    !/^[a-zA-Z0-9_-]{1,63}$/.test(env.CF_WORKER_NAME) ||
    !env.CF_MONITOR_START
  )
    fail("provider_monitor_unconfigured");
  const start = Date.parse(env.CF_MONITOR_START!);
  if (!Number.isFinite(start) || start > now)
    fail("provider_monitor_unconfigured");
  return {
    start: Math.max(now - 30 * MINUTE, start),
    day: new Date(now).toISOString().slice(0, 10),
    token: env.CF_ANALYTICS_TOKEN!,
    account: env.CF_ACCOUNT_ID!,
    worker: env.CF_WORKER_NAME!,
  };
}
/** Exactly one bounded analytics query. No mutation, introspection or credential verification calls. */
function query(
  account: string,
  worker: string,
  start: string,
  end: string,
  day: string,
) {
  return `query ProviderMonitor { viewer { accounts(filter:{accountTag:${JSON.stringify(account)}}) {
 worker: workersInvocationsAdaptive(limit:1000,filter:{scriptName:${JSON.stringify(worker)},datetime_geq:${JSON.stringify(start)},datetime_leq:${JSON.stringify(end)}},orderBy:[datetime_DESC]) { dimensions { datetime eventType status httpResponseStatus } quantiles { cpuTimeP99 } sum { requests errors } }
 accountWorkers: workersInvocationsAdaptive(limit:1,filter:{datetime_geq:${JSON.stringify(day + "T00:00:00Z")},datetime_leq:${JSON.stringify(end)}}) { sum { requests } }
 d1: d1AnalyticsAdaptiveGroups(limit:1,filter:{date_geq:${JSON.stringify(day)},date_leq:${JSON.stringify(day)}}) { sum { rowsRead rowsWritten } }
 storage: d1StorageAdaptiveGroups(limit:11,filter:{date_geq:${JSON.stringify(day)},date_leq:${JSON.stringify(day)}}) { dimensions { databaseId } max { databaseSizeBytes } }
 } } }`;
}
interface Parsed {
  observation_state: ProviderHealth["observation_state"];
  sample_count: number;
  observed_requests: number | null;
  max_p99_ms: number | null;
  errors: number | null;
  statuses_json: string;
  event_types_json: string;
  last_sample_at: string | null;
  last_observed_p99_ms: number | null;
  workers_requests: number | null;
  d1_rows_read: number | null;
  d1_rows_written: number | null;
  storage_bytes: number | null;
  max_database_bytes: number | null;
  storage_databases: number | null;
  incidents: string[];
  diagnostics: string[];
}
function parse(
  body: any,
  start: number,
  end: number,
  previous: ProviderHealth,
  day: string,
): Parsed {
  if (
    body?.errors !== undefined &&
    body.errors !== null &&
    (!Array.isArray(body.errors) || body.errors.length)
  )
    fail("provider_monitor_graphql");
  if (
    !body?.data?.viewer ||
    !Array.isArray(body.data.viewer.accounts) ||
    body.data.viewer.accounts.length !== 1
  )
    fail();
  const a = body.data.viewer.accounts[0];
  shape(a, ["worker", "accountWorkers", "d1", "storage"]);
  const worker = array(a.worker, MAX_ROWS),
    workers = array(a.accountWorkers, 1),
    d1 = array(a.d1, 1),
    storage = array(a.storage, 11);
  const incidents: string[] = [],
    diagnostics: string[] = [],
    statuses: Record<string, number> = {},
    events: Record<string, number> = {};
  let max: number | null = null,
    latest: string | null = null,
    requests: number | null = worker.length ? 0 : null,
    errors: number | null = worker.length ? 0 : null;
  for (const row of worker) {
    shape(row, ["dimensions", "quantiles", "sum"]);
    shape(row.dimensions, [
      "datetime",
      "eventType",
      "status",
      "httpResponseStatus",
    ]);
    shape(row.quantiles, ["cpuTimeP99"]);
    shape(row.sum, ["requests", "errors"]);
    const at = iso(row.dimensions.datetime);
    if (at < Math.floor(start / 1000) * 1000 || at > end) fail();
    const type = row.dimensions.eventType,
      status = row.dimensions.status,
      http = row.dimensions.httpResponseStatus;
    if (
      !EVENTS.has(type) ||
      !STATES.has(status) ||
      !Number.isInteger(http) ||
      http < 0 ||
      http > 599
    )
      fail();
    const n = count(row.sum.requests),
      e = count(row.sum.errors),
      cpu = positive(row.quantiles.cpuTimeP99) / 1000;
    if (e > n || n === 0) fail();
    requests! += n;
    errors! += e;
    if (!Number.isSafeInteger(requests) || !Number.isSafeInteger(errors))
      fail();
    max = Math.max(max ?? 0, cpu);
    if (!latest || at > Date.parse(latest)) latest = row.dimensions.datetime;
    statuses[status] = (statuses[status] || 0) + n;
    events[type] = (events[type] || 0) + n;
    if (status === "exceededCpu") incidents.push("provider_cpu_exceeded");
  }
  if (worker.length === MAX_ROWS) incidents.push("provider_samples_truncated");
  if (max !== null && max > 10) incidents.push("provider_cpu_limit");
  if (errors !== null && errors > 0) incidents.push("provider_worker_errors");
  if (!worker.length) {
    diagnostics.push("provider_no_observations");
    for (const code of incidentList(previous.incidents_json))
      if (CPU_INCIDENTS.has(code)) incidents.push(code);
  }
  let accountRequests: number | null = null,
    reads: number | null = null,
    writes: number | null = null;
  if (workers.length) {
    shape(workers[0], ["sum"]);
    shape(workers[0].sum, ["requests"]);
    accountRequests = count(workers[0].sum.requests);
  }
  if (d1.length) {
    shape(d1[0], ["sum"]);
    shape(d1[0].sum, ["rowsRead", "rowsWritten"]);
    reads = count(d1[0].sum.rowsRead);
    writes = count(d1[0].sum.rowsWritten);
  }
  if (accountRequests === null || reads === null || writes === null) {
    if (end - Date.parse(day + "T00:00:00Z") < 20 * MINUTE)
      diagnostics.push("quota_period_start_grace");
    else incidents.push("provider_quotas_unavailable");
  }
  if (accountRequests !== null && accountRequests >= 80000)
    incidents.push("provider_request_headroom");
  if (reads !== null && reads >= 4000000)
    incidents.push("provider_d1_read_headroom");
  if (writes !== null && writes >= 80000)
    incidents.push("provider_d1_write_headroom");
  const databases = new Map<string, number>();
  for (const row of storage) {
    shape(row, ["dimensions", "max"]);
    shape(row.dimensions, ["databaseId"]);
    shape(row.max, ["databaseSizeBytes"]);
    if (
      typeof row.dimensions.databaseId !== "string" ||
      !/^[a-zA-Z0-9-]{1,80}$/.test(row.dimensions.databaseId)
    )
      fail();
    const n = count(row.max.databaseSizeBytes);
    databases.set(
      row.dimensions.databaseId,
      Math.max(databases.get(row.dimensions.databaseId) ?? 0, n),
    );
  }
  if (storage.length >= 11 || databases.size > 10)
    incidents.push("provider_d1_database_limit");
  const sizes = [...databases.values()],
    total = sizes.length ? sizes.reduce((a, b) => a + b, 0) : null,
    biggest = sizes.length ? Math.max(...sizes) : null;
  if (total !== null && !Number.isSafeInteger(total)) fail();
  if (total !== null && total >= 4000000000)
    incidents.push("provider_d1_account_storage_headroom");
  if (biggest !== null && biggest >= 400000000)
    incidents.push("provider_d1_database_storage_headroom");
  if (!storage.length) diagnostics.push("provider_storage_unavailable");
  return {
    observation_state: worker.length ? "observed" : "no_observations",
    sample_count: worker.length,
    observed_requests: requests,
    max_p99_ms: max,
    errors,
    statuses_json: JSON.stringify(statuses),
    event_types_json: JSON.stringify(events),
    last_sample_at: latest ?? previous.last_sample_at,
    last_observed_p99_ms: max ?? previous.last_observed_p99_ms,
    workers_requests: accountRequests,
    d1_rows_read: reads,
    d1_rows_written: writes,
    storage_bytes: total,
    max_database_bytes: biggest,
    storage_databases: sizes.length || null,
    incidents: [...new Set(incidents)],
    diagnostics: [...new Set(diagnostics)],
  };
}
export async function monitorProvider(
  env: ProviderMonitorEnv,
  force = false,
  fetcher: typeof fetch = fetch,
): Promise<ProviderHealth> {
  let previous = await one<ProviderHealth>(
    env,
    "SELECT * FROM provider_health WHERE id=1",
  );
  if (!previous) throw new Fault("provider_monitor_schema_missing", 503);
  const now = Date.now(),
    owner = uuid(),
    at = new Date(now).toISOString();
  const claim = await run(
    env,
    "UPDATE provider_health SET attempted_at=?,lease_owner=?,lease_until=? WHERE id=1 AND (lease_until IS NULL OR lease_until<=?) AND (?=1 OR attempted_at IS NULL OR attempted_at<=?)",
    at,
    owner,
    new Date(now + MINUTE).toISOString(),
    at,
    force ? 1 : 0,
    new Date(now - INTERVAL).toISOString(),
  );
  if (!claim.meta.changes)
    return (await one<ProviderHealth>(
      env,
      "SELECT * FROM provider_health WHERE id=1",
    ))!;
  previous = (await one<ProviderHealth>(
    env,
    "SELECT * FROM provider_health WHERE id=1",
  ))!;
  let start: string | null = null,
    end: string | null = null,
    day: string | null = null,
    parsed: Parsed | null = null,
    failure: string | null = null;
  let phase: MonitorPhase = "configuration";
  let failureDiagnostics: string[] = [];
  try {
    const cfg = configuration(env, now);
    start = new Date(cfg.start).toISOString();
    end = at;
    day = cfg.day;
    phase = "request_prepare";
    const init: RequestInit = {
      method: "POST",
      redirect: "manual",
      headers: {
        Authorization: "Bearer " + cfg.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query: query(cfg.account, cfg.worker, start, end, day),
      }),
      signal: AbortSignal.timeout(10000),
    };
    const send = fetcher;
    phase = "fetch";
    const response = await send(ENDPOINT, init);
    phase = "response_status";
    // workerd supports manual/follow, not error. Never forward the bearer to a redirect.
    if (response.status >= 300 && response.status < 400)
      fail("provider_monitor_redirect");
    if (response.status === 401 || response.status === 403)
      fail("provider_monitor_credentials");
    if (!response.ok) fail("provider_monitor_http");
    phase = "response_body";
    const raw = await response.text();
    if (new TextEncoder().encode(raw).length > MAX_BYTES)
      fail("provider_monitor_response_limit");
    phase = "json_parse";
    const body: unknown = JSON.parse(raw);
    phase = "dataset_parse";
    parsed = parse(body, cfg.start, now, previous, day);
  } catch (error) {
    failure = failureCode(error, phase);
    failureDiagnostics = [
      "provider_stage_" + phase,
      "provider_cause_" + failureCause(error, phase),
    ];
  }
  try {
    const checkedAt = new Date(Date.now()).toISOString();
    if (parsed) {
      await run(
        env,
        "UPDATE provider_health SET checked_at=?,window_start=?,window_end=?,account_day=?,valid=1,observation_state=?,sample_count=?,observed_requests=?,max_p99_ms=?,errors=?,statuses_json=?,event_types_json=?,last_sample_at=?,last_observed_p99_ms=?,workers_requests=?,d1_rows_read=?,d1_rows_written=?,storage_bytes=?,max_database_bytes=?,storage_databases=?,incidents_json=?,diagnostics_json=?,lease_owner=NULL,lease_until=NULL WHERE id=1 AND lease_owner=?",
        checkedAt,
        start,
        end,
        day,
        parsed.observation_state,
        parsed.sample_count,
        parsed.observed_requests,
        parsed.max_p99_ms,
        parsed.errors,
        parsed.statuses_json,
        parsed.event_types_json,
        parsed.last_sample_at,
        parsed.last_observed_p99_ms,
        parsed.workers_requests,
        parsed.d1_rows_read,
        parsed.d1_rows_written,
        parsed.storage_bytes,
        parsed.max_database_bytes,
        parsed.storage_databases,
        JSON.stringify(parsed.incidents),
        JSON.stringify(parsed.diagnostics),
        owner,
      );
    } else
      await run(
        env,
        "UPDATE provider_health SET checked_at=?,window_start=?,window_end=?,account_day=?,valid=0,observation_state='unavailable',sample_count=0,observed_requests=NULL,max_p99_ms=NULL,errors=NULL,statuses_json='{}',event_types_json='{}',workers_requests=NULL,d1_rows_read=NULL,d1_rows_written=NULL,storage_bytes=NULL,max_database_bytes=NULL,storage_databases=NULL,incidents_json=?,diagnostics_json=?,lease_owner=NULL,lease_until=NULL WHERE id=1 AND lease_owner=?",
        checkedAt,
        start,
        end,
        day,
        JSON.stringify([failure || "provider_monitor_unavailable"]),
        JSON.stringify(failureDiagnostics),
        owner,
      );
    const health = (await one<ProviderHealth>(
      env,
      "SELECT * FROM provider_health WHERE id=1",
    ))!;
    const incidents = incidentList(health.incidents_json);
    if (incidents.length) await pauseFor(env, incidents[0]);
    return health;
  } catch {
    await pauseFor(env, "provider_monitor_storage_failure");
    throw new Fault("provider_monitor_storage_failure", 503);
  }
}
export async function assertProviderHealthy(
  env: ProviderMonitorEnv,
  postId: string,
  observed?: ProviderHealth | null,
): Promise<ProviderHealth> {
  const health =
    observed === undefined
      ? await one<ProviderHealth>(
          env,
          "SELECT * FROM provider_health WHERE id=1",
        )
      : observed;
  let reason: string | null = null;
  if (env.MODE !== "LIVE") reason = "provider_live_mode_required";
  else if (!health) reason = "provider_health_unavailable";
  else if (
    !health.checked_at ||
    !Number.isFinite(Date.parse(health.checked_at)) ||
    Date.parse(health.checked_at) > Date.now() + MINUTE ||
    Date.parse(health.checked_at) < Date.now() - FRESHNESS
  )
    reason = "provider_health_stale";
  else {
    let stored: any;
    try {
      stored = JSON.parse(health.incidents_json);
    } catch {
      stored = null;
    }
    if (
      !Array.isArray(stored) ||
      stored.some((c: any) => typeof c !== "string" || !CODES.has(c))
    )
      reason = "provider_health_unavailable";
    else if (stored.length) reason = stored[0];
    else if (!health.valid) reason = "provider_health_unavailable";
  }
  if (
    !reason &&
    env.LIVE_CANARY_ACCEPTED !== "true" &&
    (!env.LIVE_CANARY_POST_ID || postId !== env.LIVE_CANARY_POST_ID)
  )
    reason = "provider_canary_required";
  if (reason) {
    await pauseFor(env, reason);
    throw new Fault(reason, 409);
  }
  return health!;
}
