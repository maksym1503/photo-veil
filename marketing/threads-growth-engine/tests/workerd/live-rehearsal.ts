import { Env, one } from "../../src/types";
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
interface Guard {
  account_id: string;
  generation: number;
  reviewed: number;
  user_id: string;
  username: string;
  issued_at: string;
  expires_at: string;
  settings_json: string;
  id: string;
  status: string;
  container_id: string | null;
  remote_id: string | null;
  ready_at: string | null;
  approved_hash: string | null;
  media_json: string;
  post_count: number;
  history_count: number;
  foreign_rows: number;
  quota_at: string | null;
  quota_generation: number | null;
}
async function guard(env: RehearsalEnv, id: string) {
  return one<Guard>(
    env,
    `SELECT a.account_id,a.generation,a.reviewed,c.user_id,c.username,c.issued_at,c.expires_at,s.value settings_json,p.id,p.status,p.container_id,p.remote_id,p.ready_at,p.approved_hash,p.media_json,q.checked_at quota_at,q.generation quota_generation,
 (SELECT count(*) FROM posts) post_count,
 (SELECT count(*) FROM posts WHERE id GLOB 'synthetic-history-[0-9][0-9][0-9]' AND CAST(substr(id,19) AS INTEGER) BETWEEN 0 AND 97) history_count,
 (SELECT count(*) FROM posts WHERE account_id IS NOT '${SYNTHETIC_ACCOUNT}' OR (id NOT IN ('synthetic-cpu-text','synthetic-cpu-image') AND id NOT GLOB 'synthetic-history-[0-9][0-9][0-9]') OR (remote_id IS NOT NULL AND remote_id!='bench-remote' AND remote_id NOT GLOB 'synthetic-*') OR (container_id IS NOT NULL AND container_id!='bench-container' AND container_id NOT GLOB 'synthetic-*')) foreign_rows
 FROM account_context a JOIN credentials c ON c.id=1 JOIN settings s ON s.id=1 JOIN posts p ON p.id=? LEFT JOIN meta_quota q ON q.account_id=a.account_id WHERE a.id=1`,
    id,
  );
}
function safeGuard(g: Guard | null, image: boolean) {
  if (
    !g ||
    g.account_id !== SYNTHETIC_ACCOUNT ||
    g.user_id !== SYNTHETIC_ACCOUNT ||
    g.username !== "synthetic-cpu" ||
    g.reviewed !== 1 ||
    g.post_count !== 99 ||
    g.history_count !== 98 ||
    g.foreign_rows !== 0 ||
    !g.approved_hash ||
    !["approved", "processing", "published"].includes(g.status) ||
    !Number.isFinite(Date.parse(g.expires_at)) ||
    !Number.isFinite(Date.parse(g.issued_at)) ||
    Date.parse(g.expires_at) <= Date.now() + 14 * 86400000 ||
    Date.parse(g.issued_at) > Date.now() + 60000
  )
    return false;
  let settings: any, media: any;
  try {
    settings = JSON.parse(g.settings_json);
    media = JSON.parse(g.media_json);
  } catch {
    return false;
  }
  if (
    settings.pause !== false ||
    settings.dailyVolume !== 3 ||
    settings.linkTarget !== 1 ||
    settings.monthlyBudgetMicros !== 0 ||
    settings.autoGenerate !== false ||
    !Array.isArray(media)
  )
    return false;
  return image
    ? media.length === 1 &&
        media[0].key === "synthetic-example.png" &&
        media[0].sha256 === "f".repeat(64) &&
        media[0].width === 320 &&
        media[0].height === 320 &&
        media[0].bytes === 1024 &&
        media[0].mime === "image/png" &&
        media[0].approved === true
    : media.length === 0;
}
function phaseMatches(g: Guard, phase: string) {
  const step = phase.replace("image-", "");
  const freshQuota =
    !!g.quota_at &&
    g.quota_generation === g.generation &&
    Date.parse(g.quota_at) >= Date.now() - 15 * 60000 &&
    Date.parse(g.quota_at) <= Date.now();
  if (step === "quota")
    return g.status === "approved" && !g.container_id && !freshQuota;
  if (step === "create")
    return g.status === "approved" && !g.container_id && freshQuota;
  if (step === "ready")
    return (
      g.status === "processing" &&
      g.container_id === "bench-container" &&
      !g.ready_at
    );
  return (
    g.status === "processing" &&
    g.container_id === "bench-container" &&
    !!g.ready_at &&
    Date.parse(g.ready_at) >= Date.now() - 10 * 60000
  );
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
    if (req.headers.get("x-rehearsal-phase") !== env.REHEARSAL_PHASE)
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
      const before = await guard(env, id);
      if (!safeGuard(before, phase.startsWith("image-")))
        return json({ error: "synthetic_data_required" }, 409);
      if (!phaseMatches(before!, phase))
        return json({ error: "phase_state_mismatch" }, 409);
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
      const measurement = metered(env),
        transport = createSyntheticTransport(env.PUBLIC_ORIGIN!);
      let result: any;
      try {
        result = await tick(measurement.env, transport.fetcher);
      } finally {
        await measurement.flush();
      }
      const after = await one<{
        status: string;
        container_id: string | null;
        remote_id: string | null;
        ready_at: string | null;
        permalink: string | null;
        quota_at: string | null;
        quota_generation: number | null;
      }>(
        env,
        "SELECT p.status,p.container_id,p.remote_id,p.ready_at,p.permalink,q.checked_at quota_at,q.generation quota_generation FROM posts p LEFT JOIN meta_quota q ON q.account_id=p.account_id WHERE p.id=?",
        id,
      );
      if (!after) return json({ error: "post_state_missing" }, 500);
      const expected = phase.replace("image-", "");
      const quotaFresh =
        after.quota_generation === before!.generation &&
        !!after.quota_at &&
        Date.parse(after.quota_at) >= invocationStartedAt &&
        Date.parse(after.quota_at) <= Date.now();
      const completed =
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
            fixtureExtraBridges: 2,
          },
          account: SYNTHETIC_ACCOUNT,
          phase,
          ncalls: transport.calls.length,
          quotaFresh,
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
    } catch {
      return json({ error: "synthetic_rehearsal_failed" }, 500);
    }
  },
};
