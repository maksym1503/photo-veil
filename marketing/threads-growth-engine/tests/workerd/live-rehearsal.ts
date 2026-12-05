import { Env } from "../../src/types";
import { authorized } from "../../src/security";
import { metered } from "../../src/meter";
import { tick } from "../../src/publisher";

export const SYNTHETIC_ACCOUNT = "synthetic-cpu-account";
export const SYNTHETIC_TOKEN = "synthetic-token-never-valid";
export const SYNTHETIC_KEY = btoa(
  String.fromCharCode(...new Uint8Array(32).fill(7)),
);
export const SYNTHETIC_PERMALINK =
  "https://www.threads.net/@synthetic-cpu/post/bench-remote";
const phases = new Set([
  "quota",
  "create",
  "ready",
  "publish",
  "image-quota",
  "image-create",
  "image-ready",
  "image-publish",
]);
export interface RehearsalEnv extends Env {
  REHEARSAL?: string;
  REHEARSAL_DB_NAME?: string;
  REHEARSAL_PHASE?: string;
  REHEARSAL_RUN_NONCE?: string;
}
const reject = (): never => {
  throw new Error("synthetic_transport_rejected");
};
function pairs(params: URLSearchParams, expected: Record<string, string>) {
  return (
    [...params].length === Object.keys(expected).length &&
    Object.entries(expected).every(([k, v]) => params.get(k) === v)
  );
}
function benchOrigin(value: string) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" &&
      /^vail-cpu-rehearsal-[a-f0-9]{8}\.[a-z0-9-]+\.workers\.dev$/.test(
        u.hostname,
      ) &&
      !u.username &&
      !u.password &&
      !u.port &&
      u.pathname === "/" &&
      !u.search &&
      !u.hash
      ? u.origin
      : null;
  } catch {
    return null;
  }
}
/** Fully local provider double: rejects every unrecognized route/parameter; never calls native fetch. */
export function createSyntheticTransport(origin: string) {
  const safeOrigin = benchOrigin(origin);
  if (!safeOrigin) reject();
  const calls: {
    route: "quota" | "create" | "ready" | "publish" | "info";
    method: string;
  }[] = [];
  const fetcher = (async (input: any, init?: RequestInit) => {
    if (!(typeof input === "string" || input instanceof URL)) reject();
    const u = new URL(String(input)),
      method = (init?.method || "GET").toUpperCase();
    if (
      u.origin !== "https://graph.threads.com" ||
      u.username ||
      u.password ||
      u.hash ||
      new Headers(init?.headers).get("authorization") !==
        "Bearer " + SYNTHETIC_TOKEN
    )
      reject();
    if (
      method === "GET" &&
      u.pathname === `/v1.0/${SYNTHETIC_ACCOUNT}/threads_publishing_limit` &&
      pairs(u.searchParams, { fields: "quota_usage,config" })
    ) {
      calls.push({ route: "quota", method });
      return Response.json({
        data: [{ quota_usage: 0, config: { quota_total: 250 } }],
      });
    }
    if (
      method === "GET" &&
      u.pathname === "/v1.0/bench-container" &&
      pairs(u.searchParams, { fields: "id,status,error_message" })
    ) {
      calls.push({ route: "ready", method });
      return Response.json({ id: "bench-container", status: "FINISHED" });
    }
    if (
      method === "GET" &&
      u.pathname === "/v1.0/bench-remote" &&
      pairs(u.searchParams, { fields: "id,permalink,text,timestamp" })
    ) {
      calls.push({ route: "info", method });
      return Response.json({
        id: "bench-remote",
        permalink: SYNTHETIC_PERMALINK,
      });
    }
    if (
      method !== "POST" ||
      u.search ||
      !(typeof init?.body === "string" || init?.body instanceof URLSearchParams)
    )
      reject();
    const body = new URLSearchParams(init!.body as string | URLSearchParams);
    if (
      u.pathname === `/v1.0/${SYNTHETIC_ACCOUNT}/threads_publish` &&
      pairs(body, { creation_id: "bench-container" })
    ) {
      calls.push({ route: "publish", method });
      return Response.json({ id: "bench-remote" });
    }
    if (u.pathname !== `/v1.0/${SYNTHETIC_ACCOUNT}/threads`) reject();
    const type = body.get("media_type"),
      text = body.get("text");
    if (!text || new TextEncoder().encode(text).length > 500) reject();
    if (type === "TEXT" && !pairs(body, { media_type: "TEXT", text: text! }))
      reject();
    if (type === "IMAGE") {
      const image = body.get("image_url"),
        alt = body.get("alt_text");
      if (
        !image ||
        !alt ||
        !pairs(body, {
          media_type: "IMAGE",
          text: text!,
          image_url: image!,
          alt_text: alt!,
        })
      )
        reject();
      const url = new URL(image!);
      if (
        url.origin !== safeOrigin ||
        url.pathname !== "/delivery/synthetic-example.png" ||
        url.hash ||
        url.username ||
        url.password ||
        url.searchParams.get("sha") !== "f".repeat(64) ||
        !/^[A-Za-z0-9_-]{43}$/.test(url.searchParams.get("sig") || "") ||
        !/^\d+$/.test(url.searchParams.get("expires") || "") ||
        [...url.searchParams].length !== 3
      )
        reject();
    } else if (type !== "TEXT") reject();
    calls.push({ route: "create", method });
    return Response.json({ id: "bench-container" });
  }) as typeof fetch;
  return { fetcher, calls };
}
export function reservedRehearsalMinute(minute: number) {
  return minute % 15 === 0 || minute === 5;
}
function json(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
function isolated(env: RehearsalEnv) {
  const name = env.REHEARSAL_DB_NAME,
    origin = env.PUBLIC_ORIGIN && benchOrigin(env.PUBLIC_ORIGIN);
  return (
    env.REHEARSAL === "synthetic-only" &&
    (env.REHEARSAL_RUN_NONCE === undefined ||
      (typeof env.REHEARSAL_RUN_NONCE === "string" &&
        /^[a-f0-9]{32}$/i.test(env.REHEARSAL_RUN_NONCE))) &&
    typeof name === "string" &&
    /^vail-cpu-rehearsal-[a-f0-9]{8}$/.test(name) &&
    !!origin &&
    new URL(origin).hostname.startsWith(name + ".") &&
    env.EXPECTED_THREADS_USER_ID === SYNTHETIC_ACCOUNT &&
    env.TOKEN_ENCRYPTION_KEY === SYNTHETIC_KEY &&
    env.MODE === "LIVE" &&
    env.LIVE_PUBLISHING === "true" &&
    env.OWNER_LIVE_APPROVAL === "synthetic-only" &&
    env.ZERO_COST === "true" &&
    env.LIVE_CANARY_ACCEPTED === "true" &&
    !env.THREADS_APP_ID &&
    !env.THREADS_APP_SECRET &&
    !env.CF_ANALYTICS_TOKEN &&
    !env.OPENAI_API_KEY &&
    !env.ANTHROPIC_API_KEY &&
    !env.ALERT_WEBHOOK_URL
  );
}
interface RehearsalProof {
  status: string;
  container_id: string | null;
  remote_id: string | null;
  ready_at: string | null;
  permalink: string | null;
  quota_at: string | null;
  quota_generation: number | null;
  generation: number;
  audit_count: number;
  published_event_count: number;
  batchNumber?: number;
}
class RehearsalGuardFailure extends Error {}

/** Fixture-only binding: same native bridges, transactional isolation checks and committed proof. */
export function guardedRehearsalBinding(
  env: RehearsalEnv,
  id: string,
  phase: string,
  startedAt: number,
) {
  const raw = env.DB,
    tracked = new WeakMap<
      object,
      { original: D1PreparedStatement; sql: string }
    >();
  const expected = phase.replace("image-", ""),
    image = phase.startsWith("image-");
  const expectedAudit = (
    {
      quota: "threads_publishing_limit:200",
      create: "threads:200",
      ready: "object:200",
      publish: "threads_publish:200",
    } as Record<string, string>
  )[expected];
  if (
    !isolated(env) ||
    !phases.has(phase) ||
    id !== (image ? "synthetic-cpu-image" : "synthetic-cpu-text")
  )
    throw new RehearsalGuardFailure();
  let initial = true,
    blocked = false,
    generation: number | null = null;
  let latest: RehearsalProof | null = null,
    transition: RehearsalProof | null = null;
  let nativeBatches = 0,
    fixtureStatements = 0;
  const initialPhase =
    expected === "quota"
      ? "p.status='approved' AND p.container_id IS NULL AND NOT EXISTS(SELECT 1 FROM meta_quota q WHERE q.account_id=a.account_id AND q.generation=a.generation AND q.checked_at BETWEEN ? AND ?)"
      : expected === "create"
        ? "p.status='approved' AND p.container_id IS NULL AND EXISTS(SELECT 1 FROM meta_quota q WHERE q.account_id=a.account_id AND q.generation=a.generation AND q.checked_at BETWEEN ? AND ?)"
        : expected === "ready"
          ? "p.status='processing' AND p.container_id='bench-container' AND p.ready_at IS NULL"
          : "p.status='processing' AND p.container_id='bench-container' AND p.ready_at BETWEEN ? AND ?";
  const mediaCheck = image
    ? "json_array_length(p.media_json)=1 AND json_extract(p.media_json,'$[0].key')='synthetic-example.png' AND json_extract(p.media_json,'$[0].sha256')=? AND json_extract(p.media_json,'$[0].width')=320 AND json_extract(p.media_json,'$[0].height')=320 AND json_extract(p.media_json,'$[0].bytes')=1024 AND json_extract(p.media_json,'$[0].mime')='image/png' AND json_extract(p.media_json,'$[0].approved')=1"
    : "json_array_length(p.media_json)=0";
  const identity = `EXISTS(SELECT 1 FROM account_context a JOIN credentials c ON c.id=1 JOIN settings s ON s.id=1 JOIN posts p ON p.id=? WHERE a.id=1 AND a.account_id=? AND c.user_id=a.account_id AND c.username='synthetic-cpu' AND a.reviewed=1 AND (? IS NULL OR a.generation=?) AND julianday(c.expires_at)>julianday(?)+14 AND julianday(c.issued_at)<=julianday(?)+1.0/1440 AND json_extract(s.value,'$.dailyVolume')=3 AND json_extract(s.value,'$.linkTarget')=1 AND json_extract(s.value,'$.monthlyBudgetMicros')=0 AND json_extract(s.value,'$.autoGenerate')=0 AND json_valid(p.media_json) AND json_type(p.media_json)='array' AND ${mediaCheck}`;
  const population = `(SELECT count(*) FROM posts)=99 AND (SELECT count(*) FROM posts WHERE id GLOB 'synthetic-history-[0-9][0-9][0-9]' AND CAST(substr(id,19) AS INTEGER) BETWEEN 0 AND 97)=98 AND NOT EXISTS(SELECT 1 FROM posts WHERE account_id IS NOT ? OR (id NOT IN ('synthetic-cpu-text','synthetic-cpu-image') AND id NOT GLOB 'synthetic-history-[0-9][0-9][0-9]') OR (remote_id IS NOT NULL AND remote_id!='bench-remote' AND remote_id NOT GLOB 'synthetic-*') OR (container_id IS NOT NULL AND container_id!='bench-container' AND container_id NOT GLOB 'synthetic-*'))`;
  function matches(p: RehearsalProof) {
    if (p.audit_count < 1) return false;
    if (expected === "quota")
      return (
        p.status === "approved" &&
        !p.container_id &&
        p.quota_generation === p.generation &&
        !!p.quota_at &&
        Date.parse(p.quota_at) >= startedAt &&
        Date.parse(p.quota_at) <= Date.now()
      );
    if (expected === "create")
      return (
        p.status === "processing" &&
        p.container_id === "bench-container" &&
        !p.ready_at
      );
    if (expected === "ready")
      return (
        p.status === "processing" &&
        p.container_id === "bench-container" &&
        !!p.ready_at &&
        Date.parse(p.ready_at) >= startedAt &&
        Date.parse(p.ready_at) <= Date.now()
      );
    return (
      p.status === "published" &&
      p.remote_id === "bench-remote" &&
      p.published_event_count === 1
    );
  }
  async function execute(statements: D1PreparedStatement[]) {
    if (blocked) throw new RehearsalGuardFailure();
    const records = statements.map((s) => {
      const record = tracked.get(s);
      if (!record) throw new RehearsalGuardFailure();
      return record;
    });
    // The guard changes SQLite changes(). Only an immediately preceding original mutation
    // within this same batch may supply changes(); cross-call/first-statement use is unsupported.
    for (let index = 0; index < records.length; index++) {
      if (
        /\bchanges\s*\(/i.test(records[index].sql) &&
        (index === 0 ||
          !/^(?:UPDATE|INSERT|DELETE|REPLACE)\b/i.test(
            records[index - 1].sql.trim(),
          ))
      )
        throw new RehearsalGuardFailure();
    }
    const originals = records.map((r) => r.original);
    const first = initial,
      now = new Date().toISOString(),
      guardId = crypto.randomUUID();
    if (first && reservedRehearsalMinute(new Date().getUTCMinutes())) {
      blocked = true;
      throw new RehearsalGuardFailure();
    }
    const args: unknown[] = [
      id,
      SYNTHETIC_ACCOUNT,
      generation,
      generation,
      now,
      now,
    ];
    if (image) args.push("f".repeat(64));
    let condition = identity;
    if (first) {
      condition +=
        " AND json_extract(s.value,'$.pause')=0 AND p.approved_hash IS NOT NULL AND p.approved_hash!='' AND " +
        initialPhase;
      if (
        expected === "quota" ||
        expected === "create" ||
        expected === "publish"
      )
        args.push(
          new Date(
            Date.now() - (expected === "publish" ? 10 : 15) * 60000,
          ).toISOString(),
          now,
        );
    }
    condition += ") AND " + population;
    args.push(SYNTHETIC_ACCOUNT);
    // NULL uses a distinct NOT NULL failure, distinguishable from production intent CHECK guards.
    const guard = raw
      .prepare(
        `INSERT INTO operation_guards(id,ok) VALUES(?,CASE WHEN ${condition} THEN 1 ELSE NULL END)`,
      )
      .bind(guardId, ...args);
    const proof = raw
      .prepare(
        "SELECT p.status,p.container_id,p.remote_id,p.ready_at,p.permalink,q.checked_at quota_at,q.generation quota_generation,a.generation,(SELECT count(*) FROM events WHERE kind='meta_api' AND code=? AND at>=?) audit_count,(SELECT count(*) FROM events WHERE kind='published' AND entity_id=p.id AND code='success' AND at>=?) published_event_count FROM posts p JOIN account_context a ON a.id=1 LEFT JOIN meta_quota q ON q.account_id=p.account_id WHERE p.id=?",
      )
      .bind(
        expectedAudit,
        new Date(startedAt).toISOString(),
        new Date(startedAt).toISOString(),
        id,
      );
    nativeBatches++;
    fixtureStatements += 3;
    try {
      const result = await raw.batch([
        guard,
        ...originals,
        proof,
        raw.prepare("DELETE FROM operation_guards WHERE id=?").bind(guardId),
      ]);
      initial = false;
      const previous = latest;
      latest =
        (result[originals.length + 1]
          .results[0] as unknown as RehearsalProof) ?? null;
      if (latest) {
        generation ??= latest.generation;
        const checkpointChanged =
          !!previous &&
          (expected === "quota"
            ? latest.quota_at !== previous.quota_at ||
              latest.quota_generation !== previous.quota_generation
            : expected === "create"
              ? latest.container_id !== previous.container_id
              : expected === "ready"
                ? latest.ready_at !== previous.ready_at
                : latest.remote_id !== previous.remote_id &&
                  latest.published_event_count >
                    previous.published_event_count);
        if (
          !transition &&
          previous &&
          checkpointChanged &&
          latest.audit_count > previous.audit_count &&
          matches(latest)
        )
          transition = { ...latest, batchNumber: nativeBatches };
      }
      return result.slice(1, originals.length + 1);
    } catch (error) {
      if (
        first ||
        /NOT NULL constraint failed: operation_guards\.ok/.test(String(error))
      ) {
        blocked = true;
        throw new RehearsalGuardFailure();
      }
      throw error;
    }
  }
  function wrap(
    original: D1PreparedStatement,
    sql: string,
  ): D1PreparedStatement {
    const stmt = {
      bind: (...values: unknown[]) => wrap(original.bind(...values), sql),
      all: async () => (await execute([stmt as D1PreparedStatement]))[0],
      run: async () => (await execute([stmt as D1PreparedStatement]))[0],
      first: async (column?: string) => {
        const r = (await execute([stmt as D1PreparedStatement]))[0]
          .results[0] as Record<string, unknown> | undefined;
        return column ? (r?.[column] ?? null) : (r ?? null);
      },
      raw: async () => {
        throw new RehearsalGuardFailure();
      },
    };
    tracked.set(stmt, { original, sql });
    return stmt as D1PreparedStatement;
  }
  return {
    binding: {
      prepare: (sql: string) => wrap(raw.prepare(sql), sql),
      batch: execute,
      exec: async () => {
        throw new RehearsalGuardFailure();
      },
      dump: async () => {
        throw new RehearsalGuardFailure();
      },
    } as unknown as D1Database,
    proof: () => transition,
    latest: () => latest,
    statistics: () => ({
      nativeBatches,
      fixtureStatements,
      fixtureExtraBridges: 0,
    }),
  };
}
export default {
  async fetch(req: Request, env: RehearsalEnv) {
    const invocationStartedAt = Date.now();
    if (new URL(req.url).pathname !== "/probe" || req.method !== "POST")
      return json({ error: "not_found" }, 404);
    if (!(await authorized(req, env)))
      return json({ error: "unauthorized" }, 401);
    if (!isolated(env) || !phases.has(env.REHEARSAL_PHASE || ""))
      return json({ error: "synthetic_isolation_required" }, 403);
    if (
      req.headers.get("x-rehearsal-phase") !== env.REHEARSAL_PHASE ||
      (env.REHEARSAL_RUN_NONCE !== undefined &&
        req.headers.get("x-rehearsal-run-nonce") !== env.REHEARSAL_RUN_NONCE)
    )
      return json({ error: "version_propagating" }, 409);
    if (reservedRehearsalMinute(new Date().getUTCMinutes()))
      return json(
        {
          error: "scheduler_phase_reserved",
          retryAt: new Date(
            (Math.floor(Date.now() / 60000) + 1) * 60000,
          ).toISOString(),
        },
        409,
      );
    const phase = env.REHEARSAL_PHASE!,
      id = phase.startsWith("image-")
        ? "synthetic-cpu-image"
        : "synthetic-cpu-text";
    try {
      const guarded = guardedRehearsalBinding(
        env,
        id,
        phase,
        invocationStartedAt,
      );
      const measurement = metered({ ...env, DB: guarded.binding }),
        transport = createSyntheticTransport(env.PUBLIC_ORIGIN!);
      let result: any;
      try {
        result = await tick(measurement.env, transport.fetcher);
      } finally {
        await measurement.flush();
      }
      const after = guarded.proof() ?? guarded.latest();
      if (!after) return json({ error: "post_state_missing" }, 500);
      const expected = phase.replace("image-", "");
      const quotaFresh =
        after.quota_generation === after.generation &&
        !!after.quota_at &&
        Date.parse(after.quota_at) >= invocationStartedAt &&
        Date.parse(after.quota_at) <= Date.now();
      const completed =
        !!guarded.proof() &&
        result?.processed === id &&
        !result?.busy &&
        !result?.error &&
        transport.calls.length === 1 &&
        transport.calls[0].route === expected;
      let status = 500;
      if (
        completed &&
        expected === "quota" &&
        quotaFresh &&
        after.status === "approved" &&
        !after.container_id
      )
        status = 201;
      if (
        completed &&
        expected === "create" &&
        after.status === "processing" &&
        after.container_id === "bench-container" &&
        !after.ready_at
      )
        status = 202;
      if (
        completed &&
        expected === "ready" &&
        after.status === "processing" &&
        after.ready_at
      )
        status = 203;
      if (
        completed &&
        expected === "publish" &&
        after.status === "published" &&
        after.remote_id === "bench-remote"
      )
        status = 200;
      return json(
        {
          syntheticOnly: true,
          nativeBridgeCounts: {
            ...measurement.snapshot(),
            fixtureExtraBridges: 0,
            fixtureSQLOverhead: guarded.statistics().fixtureStatements,
          },
          account: SYNTHETIC_ACCOUNT,
          phase,
          ncalls: transport.calls.length,
          quotaFresh,
          proof: {
            audit: after.audit_count > 0,
            publishedEvent: after.published_event_count === 1,
            committed: !!guarded.proof(),
            committedPhase: !!guarded.proof(),
            batchNumber: guarded.proof()?.batchNumber ?? null,
          },
          calls: transport.calls,
          result: {
            processed: result?.processed === id ? id : null,
            busy: result?.busy === true,
            error:
              typeof result?.error === "string" &&
              /^[a-z0-9_:-]{1,120}$/.test(result.error)
                ? result.error
                : null,
          },
          post: {
            id,
            status: after.status,
            container: after.container_id === "bench-container",
            ready: !!after.ready_at,
            remote: after.remote_id === "bench-remote",
            permalink: after.permalink === SYNTHETIC_PERMALINK,
          },
        },
        status,
      );
    } catch (error) {
      if (error instanceof RehearsalGuardFailure)
        return json({ error: "synthetic_data_required" }, 409);
      return json({ error: "synthetic_rehearsal_failed" }, 500);
    }
  },
};
