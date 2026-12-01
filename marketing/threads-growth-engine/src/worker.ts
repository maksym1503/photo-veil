import { activePolicy } from "./policy";
import {
  Env,
  Post,
  Media,
  Credential,
  Settings,
  Fault,
  rows,
  one,
  run,
  settings,
  nowISO,
  uuid,
  CATEGORIES,
} from "./types";
import {
  authorized,
  makeState,
  consumeState,
  contentHash,
  revisionHash,
  hash,
  mediaSignature,
  equalSecret,
} from "./security";
import { quality, validateMedia } from "./content";
import { connect, meta } from "./meta";
import { generate, replySuggestion } from "./ai";
import { tick, liveConfigured, reconcile } from "./publisher";
const json = (
  data: unknown,
  status = 200,
  headers: Record<string, string> = {},
) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
async function body(req: Request) {
  if (!req.headers.get("content-type")?.includes("application/json"))
    throw new Fault("json_required", 415);
  const text = await req.text();
  if (text.length > 20000) throw new Fault("body_too_large", 413);
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      throw new Error();
    return parsed;
  } catch {
    throw new Fault("invalid_json");
  }
}
async function state(env: Env) {
  const [
    posts,
    replies,
    snapshots,
    s,
    history,
    reports,
    events,
    acquisition,
    usage,
    account,
    credential,
  ] = await Promise.all([
    rows<Post>(
      env,
      "SELECT * FROM posts ORDER BY scheduled_at DESC LIMIT 1000",
    ),
    rows(env, "SELECT * FROM replies ORDER BY observed_at DESC LIMIT 500"),
    rows(env, "SELECT * FROM snapshots ORDER BY observed_at DESC LIMIT 2000"),
    settings(env),
    rows(env, "SELECT * FROM strategy_history ORDER BY at DESC LIMIT 30"),
    rows(env, "SELECT * FROM reports ORDER BY created_at DESC LIMIT 12"),
    rows(env, "SELECT * FROM events ORDER BY at DESC LIMIT 30"),
    rows(env, "SELECT * FROM acquisition ORDER BY reported_at DESC LIMIT 1000"),
    rows(env, "SELECT * FROM ai_usage ORDER BY created_at DESC LIMIT 1000"),
    rows(
      env,
      "SELECT * FROM account_snapshots ORDER BY observed_at DESC LIMIT 90",
    ),
    one<Omit<Credential, "token_cipher">>(
      env,
      "SELECT user_id,username,issued_at,expires_at FROM credentials WHERE id=1",
    ),
  ]);
  const media = await rows(env, "SELECT * FROM media WHERE approved=1");
  return {
    posts: await Promise.all(
      posts.map(async (p) => ({ ...p, revision: await revisionHash(p) })),
    ),
    replies,
    snapshots,
    media,
    settings: s,
    strategy: history,
    reports,
    health: {
      mode: env.MODE || "REVIEW",
      liveConfigured: liveConfigured(env),
      paused: s.pause,
      connected: !!credential,
      tokenExpiresAt: credential?.expires_at || null,
      autonomousPolicy: (await activePolicy(env))?.policy || null,
      aiConfigured:
        env.AI_ENABLED === "true" &&
        !!(env.OPENAI_API_KEY || env.ANTHROPIC_API_KEY),
      events,
    },
    acquisition,
    usage,
    account,
    connection: credential,
  };
}
export async function postAction(env: Env, id: string, b: any) {
  const p = await one<Post>(env, "SELECT * FROM posts WHERE id=?", id);
  if (!p) throw new Fault("post_not_found", 404);
  if (b.expected_revision !== (await revisionHash(p)))
    throw new Fault("revision_conflict_refresh_required", 409);
  let changed;
  const fence = [
    id,
    p.status,
    p.text,
    p.media_json,
    p.scheduled_at,
    p.campaign_link,
    nowISO(),
  ];
  if (
    !["draft", "approved", "processing", "failed", "missed"].includes(p.status)
  )
    throw new Fault("post_locked", 409);
  if (p.lease_until && p.lease_until > nowISO())
    throw new Fault("post_busy", 409);
  if (b.action === "approve") {
    if (Date.parse(p.scheduled_at) <= Date.now())
      throw new Fault("reschedule_required");
    const all = await rows<{ text: string }>(
      env,
      "SELECT text FROM posts WHERE id!=? AND status NOT IN ('cancelled','failed')",
      id,
    );
    const q = quality(
      p.text,
      all.map((x) => x.text),
      p.category,
    );
    if (!q.pass) throw new Fault("quality_failed:" + q.issues.join(","), 409);
    const media: Media[] = JSON.parse(p.media_json);
    if (media.some((m) => !validateMedia(m))) throw new Fault("invalid_media");
    changed = await run(
      env,
      "UPDATE posts SET status='approved',approved_hash=?,quality_json=?,last_error=NULL WHERE id=? AND status=? AND text=? AND media_json=? AND scheduled_at=? AND campaign_link IS ? AND (lease_until IS NULL OR lease_until<?)",
      await revisionHash(p),
      JSON.stringify({
        ...JSON.parse(p.quality_json),
        ...q,
        approval: { kind: "human" },
      }),
      ...fence,
    );
  } else if (b.action === "cancel")
    changed = await run(
      env,
      "UPDATE posts SET status='cancelled',approved_hash=NULL WHERE id=? AND status=? AND text=? AND media_json=? AND scheduled_at=? AND campaign_link IS ? AND (lease_until IS NULL OR lease_until<?)",
      ...fence,
    );
  else if (b.action === "edit" || b.action === "postpone") {
    const text =
      b.action === "edit"
        ? typeof b.text === "string"
          ? b.text
          : p.text
        : p.text;
    let media: Media[] = JSON.parse(p.media_json);
    if (b.media_json !== undefined) {
      if (!Array.isArray(b.media_json) || b.media_json.length > 20)
        throw new Fault("invalid_media");
      media = [];
      for (const m of b.media_json) {
        const registered = await one<Media>(
          env,
          "SELECT * FROM media WHERE key=? AND sha256=? AND approved=1",
          m.key,
          m.sha256,
        );
        if (!registered || !validateMedia({ ...registered, approved: true }))
          throw new Fault("unregistered_media");
        media.push({ ...registered, approved: true });
      }
    }
    const at = b.scheduled_at
      ? new Date(b.scheduled_at)
      : new Date(p.scheduled_at);
    if (isNaN(at.getTime()) || at.getTime() <= Date.now())
      throw new Fault("future_schedule_required");
    if (!text.trim() || new TextEncoder().encode(text).length > 500)
      throw new Fault("invalid_text");
    changed = await run(
      env,
      "UPDATE posts SET text=?,scheduled_at=?,media_json=?,campaign_link=?,content_hash=?,lease_owner=NULL,lease_until=NULL,status='draft',approved_hash=NULL,container_id=NULL,children_json='[]',attempts=0,polls=0,next_attempt_at='',quality_json=?,last_error=NULL WHERE id=? AND status=? AND text=? AND media_json=? AND scheduled_at=? AND campaign_link IS ? AND (lease_until IS NULL OR lease_until<?)",
      text,
      at.toISOString(),
      JSON.stringify(media),
      text.match(/https?:\/\/[^\s]+/)?.[0] || null,
      await contentHash(text),
      JSON.stringify(quality(text, [], p.category)),
      ...fence,
    );
  } else throw new Fault("invalid_action");
  if (changed?.meta.changes !== 1)
    throw new Fault("revision_conflict_refresh_required", 409);
  return { ok: true };
}
async function settingsAction(env: Env, b: any) {
  const s = await settings(env);
  if ("dailyVolume" in b) {
    if (
      !Number.isInteger(b.dailyVolume) ||
      b.dailyVolume < 1 ||
      b.dailyVolume > 10
    )
      throw new Fault("daily_volume_1_to_10");
    s.dailyVolume = b.dailyVolume;
  }
  if ("pause" in b) {
    if (typeof b.pause !== "boolean") throw new Fault("invalid_pause");
    s.pause = b.pause;
  }
  if ("monthlyBudgetMicros" in b) {
    if (
      !Number.isSafeInteger(b.monthlyBudgetMicros) ||
      b.monthlyBudgetMicros < 0 ||
      b.monthlyBudgetMicros > 100000000
    )
      throw new Fault("budget_range");
    s.monthlyBudgetMicros = b.monthlyBudgetMicros;
  }
  if ("autoGenerate" in b) {
    if (typeof b.autoGenerate !== "boolean")
      throw new Fault("invalid_auto_generate");
    s.autoGenerate = b.autoGenerate;
  }
  if ("model" in b) {
    if (
      typeof b.model !== "string" ||
      b.model.length > 100 ||
      (b.model && b.model !== env.LLM_MODEL)
    )
      throw new Fault("invalid_model");
    s.model = b.model;
  }
  if ("linkTarget" in b) {
    if (![0, 1, 2, 3].includes(b.linkTarget))
      throw new Fault("link_target_0_to_3");
    s.linkTarget = b.linkTarget;
  }
  const keys = [
    "dailyVolume",
    "pause",
    "monthlyBudgetMicros",
    "autoGenerate",
    "model",
    "linkTarget",
  ].filter((k) => k in b);
  if (keys.length) {
    const args = keys.flatMap((k) => [
      "$." + k,
      (s as unknown as Record<string, unknown>)[k],
    ]);
    await run(
      env,
      "UPDATE settings SET value=json_set(value," +
        keys.map(() => "?,json(?)").join(",") +
        ") WHERE id=1",
      ...args.map((v, i) => (i % 2 === 1 ? JSON.stringify(v) : v)),
    );
  }
  return settings(env);
}
export async function handle(req: Request, env: Env): Promise<Response> {
  const u = new URL(req.url),
    path = u.pathname;
  if (path === "/health")
    return json({ service: "vail-growth", mode: env.MODE || "REVIEW" });
  if (path === "/oauth/callback") {
    const session =
      (req.headers.get("cookie") || "")
        .split(";")
        .map((x) => x.trim())
        .find((x) => x.startsWith("growth_oauth="))
        ?.slice(13) || "";
    if (!(await consumeState(env, u.searchParams.get("state") || "", session)))
      throw new Fault("invalid_oauth_state", 403);
    if (u.searchParams.get("error")) throw new Fault("oauth_denied");
    const code = u.searchParams.get("code");
    if (!code) throw new Fault("oauth_code_missing");
    await connect(env, code);
    return new Response(null, {
      status: 303,
      headers: {
        Location: "/",
        "Set-Cookie":
          "growth_oauth=; Path=/oauth; HttpOnly; SameSite=Lax; Max-Age=0" +
          (u.protocol === "https:" ? "; Secure" : ""),
      },
    });
  }
  if (path.startsWith("/delivery/")) {
    if (!liveConfigured(env) || (await settings(env)).pause)
      throw new Fault("media_delivery_disabled", 403);
    const key = path.slice(10),
      expires = Number(u.searchParams.get("expires")),
      sha = u.searchParams.get("sha") || "",
      sig = u.searchParams.get("sig") || "";
    if (
      !Number.isInteger(expires) ||
      expires < Date.now() / 1000 ||
      expires > Date.now() / 1000 + 3700 ||
      !(await equalSecret(sig, await mediaSignature(env, key, sha, expires)))
    )
      throw new Fault("invalid_media_signature", 403);
    const media = await one<Media>(
      env,
      "SELECT * FROM media WHERE key=? AND sha256=? AND approved=1",
      key,
      sha,
    );
    if (!media) throw new Fault("media_not_found", 404);
    const object = await env.MEDIA.get(key);
    if (!object) throw new Fault("media_object_missing", 404);
    const bytes = await object.arrayBuffer();
    if ((await digestBytes(bytes)) !== sha)
      throw new Fault("media_digest_mismatch", 409);
    return new Response(bytes, {
      headers: {
        "Content-Type": media.mime,
        "Cache-Control": "private, max-age=60",
      },
    });
  }
  if (path.startsWith("/api/") || path.startsWith("/media/")) {
    if (!(await authorized(req, env))) throw new Fault("unauthorized", 401);
    if (path.startsWith("/media/")) return env.ASSETS.fetch(req);
    if (path === "/api/state" && req.method === "GET")
      return json(await state(env));
    if (path === "/api/settings" && req.method === "PUT")
      return json(await settingsAction(env, await body(req)));
    if (path === "/api/generate" && req.method === "POST")
      return json(await generate(env, (await body(req)).days ?? 1));
    if (path === "/api/tick" && req.method === "POST")
      return json(await tick(env));
    if (path === "/api/report" && req.method === "GET") {
      const r = await one<{ body_json: string }>(
        env,
        "SELECT body_json FROM reports ORDER BY created_at DESC LIMIT 1",
      );
      return json(r ? JSON.parse(r.body_json) : null);
    }
    if (path === "/api/oauth/start" && req.method === "POST") {
      if (
        !env.THREADS_APP_ID ||
        !env.OAUTH_REDIRECT_URI ||
        !env.EXPECTED_THREADS_USER_ID
      )
        throw new Fault("oauth_configuration_missing", 503);
      const { state, session } = await makeState(env);
      const url = new URL("https://threads.com/oauth/authorize");
      for (const [k, v] of Object.entries({
        client_id: env.THREADS_APP_ID,
        redirect_uri: env.OAUTH_REDIRECT_URI,
        scope:
          "threads_basic,threads_content_publish,threads_read_replies,threads_manage_insights",
        response_type: "code",
        state,
      }))
        url.searchParams.set(k, v);
      return json({ url: url.toString() }, 200, {
        "Set-Cookie": `growth_oauth=${session}; Path=/oauth; HttpOnly; SameSite=Lax; Max-Age=600${u.protocol === "https:" ? "; Secure" : ""}`,
      });
    }
    if (path === "/api/connection" && req.method === "DELETE") {
      const s = await settings(env);
      s.pause = true;
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE settings SET value=json_set(value,'$.pause',json('true')) WHERE id=1",
        ),
        env.DB.prepare("DELETE FROM credentials"),
        env.DB.prepare("DELETE FROM oauth_states"),
      ]);
      return json({ disconnected: true, paused: true });
    }
    const post = path.match(/^\/api\/posts\/([^/]+)$/);
    if (post && req.method === "POST")
      return json(await postAction(env, post[1], await body(req)));
    const rec = path.match(/^\/api\/reconcile\/([^/]+)$/);
    if (rec && req.method === "POST")
      return json(await reconcile(env, rec[1], await meta(env)));
    const reply = path.match(/^\/api\/replies\/([^/]+)$/);
    if (reply && req.method === "POST") {
      const r = await one<{
        id: string;
        text: string;
        classification: string;
        suggestion: string | null;
      }>(env, "SELECT * FROM replies WHERE id=?", reply[1]);
      if (!r) throw new Fault("reply_not_found", 404);
      const b = await body(req);
      if (b.action === "suggest") {
        const suggestion = await replySuggestion(env, r);
        await run(
          env,
          "UPDATE replies SET suggestion=?,status='review' WHERE id=?",
          suggestion,
          r.id,
        );
        return json({ suggestion });
      }
      if (b.action === "approve") {
        const text = typeof b.text === "string" ? b.text : r.suggestion;
        if (!text || !quality(text).pass)
          throw new Fault("reply_quality_failed");
        await run(
          env,
          "UPDATE replies SET suggestion=?,status='approved_for_manual_response' WHERE id=?",
          text,
          r.id,
        );
        return json({ approved: true, workflow: "manual_response" });
      }
      throw new Fault("invalid_action");
    }
    if (path === "/api/acquisition" && req.method === "POST") {
      const b = await body(req);
      if (
        ![
          "product_page_views",
          "downloads",
          "trial_starts",
          "subscriptions",
          "outbound_clicks",
        ].includes(b.metric) ||
        typeof b.campaign !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(b.start_date) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(b.end_date) ||
        b.start_date > b.end_date ||
        typeof b.source !== "string" ||
        !b.source.startsWith("App Store Connect export:") ||
        (!b.suppressed && (!Number.isSafeInteger(b.value) || b.value < 0))
      )
        throw new Fault("invalid_verified_acquisition_row");
      await run(
        env,
        "INSERT OR REPLACE INTO acquisition VALUES(?,?,?,?,?,?,?,?,?)",
        uuid(),
        b.start_date,
        b.end_date,
        b.campaign,
        b.metric,
        b.suppressed ? null : b.value,
        b.source,
        nowISO(),
        b.suppressed ? 1 : 0,
      );
      return json({ imported: true, source: b.source });
    }
    throw new Fault("not_found", 404);
  }
  if (!["GET", "HEAD"].includes(req.method))
    throw new Fault("method_not_allowed", 405);
  if (!["/", "/index.html", "/app.js", "/styles.css"].includes(path))
    throw new Fault("not_found", 404);
  return env.ASSETS.fetch(req);
}
async function digestBytes(bytes: ArrayBuffer) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
  )
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
export default {
  async fetch(req: Request, env: Env) {
    let response: Response;
    try {
      response = await handle(req, env);
    } catch (e) {
      const error = e instanceof Fault ? e.code : "internal_error";
      response = json({ error }, e instanceof Fault ? e.status : 500);
    }
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-store");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "no-referrer");
    headers.set(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
    return new Response(response.body, { status: response.status, headers });
  },
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(tick(env));
  },
};
