import { labApi, labScheduled } from "./lab";
import { visualReview, activateVisuals } from "./visuals";
import { verifyConnectedProfile } from "./connection-health";
import { metered } from "./meter";
import { armLive } from "./activation";
import { monitorProvider } from "./provider-monitor";
import { inventoryHealth } from "./live-safety";
import {
  activeAccount,
  disconnectAccount,
  switchAccount,
  confirmAccount,
  launchPlan,
  zeroCost,
  assertPostAccount,
} from "./accounts";
import { freeTierState } from "./free-tier";
import { importPackage, exportPerformance } from "./exchange";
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
  event,
  uuid,
  CATEGORIES,
} from "./types";
import {
  authorized,
  makeState,
  consumeState,
  consumeOAuthState,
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
  if (new TextEncoder().encode(text).length > 65536)
    throw new Fault("body_too_large", 413);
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
  const context = await activeAccount(env);
  const defs: [string, unknown[]][] = [
    [
      "SELECT * FROM posts WHERE account_id IS ? OR account_id IS NULL ORDER BY scheduled_at DESC LIMIT 15",
      [context.account_id],
    ],
    [
      "SELECT r.* FROM replies r JOIN posts p ON p.id=r.post_id WHERE p.account_id IS ? ORDER BY observed_at DESC LIMIT 100",
      [context.account_id],
    ],
    [
      "SELECT s.* FROM snapshots s JOIN posts p ON p.id=s.post_id WHERE p.account_id IS ? ORDER BY observed_at DESC LIMIT 200",
      [context.account_id],
    ],
    ["SELECT value FROM settings WHERE id=1", []],
    [
      "SELECT * FROM strategy_history WHERE account_id IS ? ORDER BY at DESC LIMIT 30",
      [context.account_id],
    ],
    [
      "SELECT * FROM reports WHERE account_id IS ? ORDER BY created_at DESC LIMIT 12",
      [context.account_id],
    ],
    ["SELECT * FROM events ORDER BY at DESC LIMIT 30", []],
    [
      "SELECT * FROM acquisition WHERE account_id IS ? ORDER BY reported_at DESC LIMIT 100",
      [context.account_id],
    ],
    ["SELECT * FROM ai_usage ORDER BY created_at DESC LIMIT 100", []],
    [
      "SELECT * FROM account_snapshots WHERE account_id IS ? ORDER BY observed_at DESC LIMIT 90",
      [context.account_id],
    ],
    [
      "SELECT user_id,username,issued_at,expires_at FROM credentials WHERE id=1",
      [],
    ],
    ["SELECT * FROM media WHERE approved=1", []],
    [
      "SELECT account_id,username,scopes,expires_at,generation FROM pending_connections WHERE id=1",
      [],
    ],
    [
      "SELECT * FROM exchange_imports WHERE account_id IS ? OR account_id IS NULL ORDER BY imported_at DESC LIMIT 20",
      [context.account_id],
    ],
    ["SELECT * FROM usage_daily ORDER BY day DESC LIMIT 7", []],
    ["SELECT * FROM live_health WHERE account_id IS ?", [context.account_id]],
    ["SELECT * FROM provider_health WHERE id=1", []],
    [
      "SELECT status,count(*) n FROM posts WHERE account_id IS ? OR account_id IS NULL GROUP BY status",
      [context.account_id],
    ],
  ];
  const result = await env.DB.batch(
    defs.map(([sql, args]) => env.DB.prepare(sql).bind(...args)),
  );
  const values = result.map((r) => r.results) as any[][];
  const [
    posts,
    replies,
    snapshots,
    settingRows,
    strategy,
    reports,
    events,
    acquisition,
    usage,
    account,
    credentials,
    media,
    pending,
    exchange,
    counters,
    inventory,
    providerHealth,
    statusTotals,
  ] = values;
  const s = JSON.parse(settingRows[0].value);
  const credential = credentials[0] || null;
  return {
    postPagination: {
      nextOffset: posts.length === 15 ? 15 : null,
      generation: context.generation,
    },
    accountContext: context,
    postTotals: Object.fromEntries(
      [
        "draft",
        "approved",
        "processing",
        "publishing",
        "published",
        "ambiguous",
        "failed",
        "cancelled",
        "missed",
      ].map((status) => [
        status,
        statusTotals.find((r) => r.status === status)?.n ?? 0,
      ]),
    ),
    pendingConnection: pending[0] || null,
    exchange,
    freeTier: await freeTierState(env, counters),
    posts,
    replies,
    snapshots,
    media,
    settings: s,
    strategy,
    reports,
    acquisition,
    usage,
    account,
    connection: credential,
    health: {
      inventory: inventory[0] || null,
      provider: providerHealth[0] || null,
      mode: env.MODE || "REVIEW",
      liveConfigured: liveConfigured(env),
      paused: s.pause,
      connected: !!credential,
      tokenExpiresAt: credential?.expires_at || null,
      autonomousPolicy: (await activePolicy(env))?.policy || null,
      aiConfigured: false,
      events,
    },
  };
}
export async function postAction(env: Env, id: string, b: any) {
  const p = await one<Post>(env, "SELECT * FROM posts WHERE id=?", id);
  if (!p) throw new Fault("post_not_found", 404);
  if (b.expected_revision !== (await revisionHash(p)))
    throw new Fault("revision_conflict_refresh_required", 409);
  const context = await activeAccount(env);
  if (zeroCost(env) && p.account_id && p.account_id !== context.account_id)
    throw new Fault("post_account_mismatch", 409);
  let changed;
  const fence = [
    id,
    p.status,
    p.text,
    p.media_json,
    p.scheduled_at,
    p.campaign_link,
    p.account_id ?? null,
    context.generation,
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
      "SELECT text FROM posts WHERE id!=? AND status NOT IN ('cancelled','failed') AND account_id IS ? ORDER BY scheduled_at DESC LIMIT 100",
      id,
      p.account_id ?? null,
    );
    if (
      b.review_reference !== undefined &&
      (typeof b.review_reference !== "string" ||
        !/^[a-zA-Z0-9._:-]{1,160}$/.test(b.review_reference))
    )
      throw new Fault("invalid_review_reference");
    const q = quality(
      p.text,
      all.map((x) => x.text),
      p.category,
    );
    if (!q.pass) throw new Fault("quality_failed:" + q.issues.join(","), 409);
    if (zeroCost(env)) await assertPostAccount(env, p);
    const media: Media[] = JSON.parse(p.media_json);
    if (media.some((m) => !validateMedia(m))) throw new Fault("invalid_media");
    changed = await run(
      env,
      "UPDATE posts SET status='approved',approved_hash=?,quality_json=?,last_error=NULL WHERE id=? AND status=? AND text=? AND media_json=? AND scheduled_at=? AND campaign_link IS ? AND account_id IS ? AND (SELECT generation FROM account_context WHERE id=1)=? AND (lease_until IS NULL OR lease_until<?)",
      await revisionHash(p),
      JSON.stringify({
        ...JSON.parse(p.quality_json),
        ...q,
        approval: {
          kind: "human",
          reference: b.review_reference || "owner_dashboard_review",
        },
      }),
      ...fence,
    );
  } else if (b.action === "cancel")
    changed = await run(
      env,
      "UPDATE posts SET status='cancelled',approved_hash=NULL WHERE id=? AND status=? AND text=? AND media_json=? AND scheduled_at=? AND campaign_link IS ? AND account_id IS ? AND (SELECT generation FROM account_context WHERE id=1)=? AND (lease_until IS NULL OR lease_until<?)",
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
      "UPDATE posts SET text=?,scheduled_at=?,media_json=?,campaign_link=?,content_hash=?,lease_owner=NULL,lease_until=NULL,status='draft',approved_hash=NULL,container_id=NULL,ready_at=NULL,children_json='[]',attempts=0,polls=0,next_attempt_at='',quality_json=?,last_error=NULL WHERE id=? AND status=? AND text=? AND media_json=? AND scheduled_at=? AND campaign_link IS ? AND account_id IS ? AND (SELECT generation FROM account_context WHERE id=1)=? AND (lease_until IS NULL OR lease_until<?)",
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
  await event(
    env,
    "content_review",
    id,
    b.action +
      ":" +
      (await revisionHash(
        b.action === "approve"
          ? p
          : (await one<Post>(env, "SELECT * FROM posts WHERE id=?", id))!,
      )),
  );
  return { ok: true };
}
async function settingsAction(env: Env, b: any) {
  const s = await settings(env);
  if (
    zeroCost(env) &&
    (b.autoGenerate === true || b.monthlyBudgetMicros > 0 || b.model)
  )
    throw new Fault("paid_ai_forbidden_zero_cost", 403);
  if ("dailyVolume" in b) {
    if (
      !Number.isInteger(b.dailyVolume) ||
      b.dailyVolume < 1 ||
      b.dailyVolume > (zeroCost(env) ? 5 : 10)
    )
      throw new Fault("daily_volume_range");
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
  if (path === "/privacy" || path === "/data-deletion")
    return env.ASSETS.fetch(new Request(new URL(path + ".html", req.url), req));
  if (path === "/health")
    return json({ service: "vail-growth", mode: env.MODE || "REVIEW" });
  if (path === "/oauth/callback") {
    const session =
      (req.headers.get("cookie") || "")
        .split(";")
        .map((x) => x.trim())
        .find((x) => x.startsWith("growth_oauth="))
        ?.slice(13) || "";
    const consumedGeneration = await consumeOAuthState(
      env,
      u.searchParams.get("state") || "",
      session,
    );
    if (consumedGeneration === null)
      throw new Fault("invalid_oauth_state", 403);
    if (u.searchParams.get("error")) throw new Fault("oauth_denied");
    const code = u.searchParams.get("code");
    if (!code) throw new Fault("oauth_code_missing");
    await connect(env, code, consumedGeneration);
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
    const object =
      env.MEDIA_BACKEND === "assets" || !env.MEDIA
        ? await env.ASSETS.fetch(new Request(new URL("/media/" + key, req.url)))
        : await env.MEDIA.get(key);
    if (!object || (object instanceof Response && !object.ok))
      throw new Fault("media_object_missing", 404);
    const bytes = await object.arrayBuffer();
    if ((await digestBytes(bytes)) !== sha)
      throw new Fault("media_digest_mismatch", 409);
    const range = req.headers.get("Range");
    if (media.mime === "video/mp4" && range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      let start = 0,
        end = bytes.byteLength - 1;
      if (!match || (!match[1] && !match[2]))
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${bytes.byteLength}` },
        });
      if (!match[1]) start = Math.max(0, bytes.byteLength - Number(match[2]));
      else {
        start = Number(match[1]);
        if (match[2]) end = Math.min(end, Number(match[2]));
      }
      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start > end ||
        start >= bytes.byteLength
      )
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${bytes.byteLength}` },
        });
      return new Response(bytes.slice(start, end + 1), {
        status: 206,
        headers: {
          "Content-Type": media.mime,
          "Accept-Ranges": "bytes",
          "Content-Range": `bytes ${start}-${end}/${bytes.byteLength}`,
          "Content-Length": String(end - start + 1),
        },
      });
    }
    return new Response(bytes, {
      headers: {
        "Accept-Ranges": media.mime === "video/mp4" ? "bytes" : "none",
        "Content-Type": media.mime,
        "Cache-Control": "private, max-age=60",
      },
    });
  }
  if (path.startsWith("/api/") || path.startsWith("/media/")) {
    if (!(await authorized(req, env))) throw new Fault("unauthorized", 401);
    if (path.startsWith("/media/")) return env.ASSETS.fetch(req);
    if (path === "/api/lab" && req.method === "GET")
      return json(await labApi(env, ""));
    if (path.startsWith("/api/lab/") && req.method === "POST")
      return json(await labApi(env, path.slice(8), await body(req)));
    if (path === "/api/accounts/verify" && req.method === "POST")
      return json(await verifyConnectedProfile(env, await body(req)));
    if (path === "/api/accounts/switch" && req.method === "POST")
      return json(await switchAccount(env, await body(req)));
    if (path === "/api/accounts/confirm" && req.method === "POST")
      return json(await confirmAccount(env, await body(req)));
    if (path === "/api/launch" && req.method === "POST")
      return json(await launchPlan(env, await body(req), true));
    if (path === "/api/launch/preview" && req.method === "GET")
      return json(
        await launchPlan(env, {
          launch_date: u.searchParams.get("launch_date"),
          daily_volume: Number(u.searchParams.get("daily_volume") || 3),
        }),
      );
    if (path === "/api/exchange/import" && req.method === "POST")
      return json(await importPackage(env, await body(req)));
    if (path === "/api/exchange/export" && req.method === "GET") {
      const format = u.searchParams.get("format") === "md" ? "md" : "json";
      const result = await exportPerformance(
        env,
        u.searchParams.get("account_id") ||
          (await activeAccount(env)).account_id,
        format,
      );
      return format === "md"
        ? new Response(
            typeof result === "string" ? result : JSON.stringify(result),
            { headers: { "Content-Type": "text/markdown" } },
          )
        : json(result);
    }
    if (path === "/api/posts/page" && req.method === "GET") {
      const c = await activeAccount(env);
      const offset = Number(u.searchParams.get("offset"));
      if (
        !u.searchParams.has("generation") ||
        !Number.isInteger(offset) ||
        offset < 0 ||
        offset > 10000 ||
        Number(u.searchParams.get("generation")) !== c.generation
      )
        throw new Fault("pagination_context_conflict", 409);
      const posts = await rows<Post>(
        env,
        "SELECT * FROM posts WHERE account_id IS ? OR account_id IS NULL ORDER BY scheduled_at DESC LIMIT 15 OFFSET ?",
        c.account_id,
        offset,
      );
      return json({
        posts,
        nextOffset: posts.length === 15 ? offset + 15 : null,
        generation: c.generation,
      });
    }
    if (path === "/api/visual-review" && req.method === "GET")
      return json(await visualReview(env));
    if (path === "/api/visual-review/validate" && req.method === "POST")
      return json(
        await activateVisuals(env, {
          ...(await body(req)),
          validate_only: true,
          review_reference: "validation-only-not-owner-approval",
        }),
      );
    if (path === "/api/visual-review/activate" && req.method === "POST")
      return json(await activateVisuals(env, await body(req)));
    if (path === "/api/state" && req.method === "GET")
      return json(await state(env));
    if (path === "/api/settings" && req.method === "PUT")
      return json(await settingsAction(env, await body(req)));
    if (path === "/api/generate" && req.method === "POST") {
      if (zeroCost(env)) throw new Fault("paid_ai_forbidden_zero_cost", 403);
      return json(await generate(env, (await body(req)).days ?? 1));
    }
    if (path === "/api/system/arm-live" && req.method === "POST")
      return json(await armLive(env, await body(req)));
    if (path === "/api/system/monitor" && req.method === "POST")
      return json(await monitorProvider(env, true));
    if (path === "/api/system/inventory" && req.method === "POST")
      return json(await inventoryHealth(env, true));
    if (path === "/api/tick" && req.method === "POST")
      return json(await tick(env));
    if (path === "/api/report" && req.method === "GET") {
      const r = await one<{ body_json: string }>(
        env,
        "SELECT body_json FROM reports WHERE account_id IS ? ORDER BY created_at DESC LIMIT 1",
        (await activeAccount(env)).account_id,
      );
      return json(r ? JSON.parse(r.body_json) : null);
    }
    if ((path === "/api/oauth/start" || path === "/api/oauth/community") && req.method === "POST") {
      const community=path === "/api/oauth/community";
      if(community) {
        const input=await body(req);
        const account=await activeAccount(env);
        if(!zeroCost(env)||!account.reviewed||input.generation!==account.generation||input.confirm!==true)throw new Fault("community_consent_required",409);
      }
      if (
        !env.THREADS_APP_ID ||
        !env.THREADS_APP_SECRET ||
        !env.OAUTH_REDIRECT_URI ||
        (!zeroCost(env) && !env.EXPECTED_THREADS_USER_ID)
      )
        throw new Fault("oauth_configuration_missing", 503);
      const { state, session } = await makeState(env);
      const url = new URL("https://threads.com/oauth/authorize");
      for (const [k, v] of Object.entries({
        client_id: env.THREADS_APP_ID,
        redirect_uri: env.OAUTH_REDIRECT_URI,
        scope:
          "threads_basic,threads_content_publish,threads_read_replies,threads_manage_insights" + (community?",threads_manage_replies,threads_keyword_search,threads_manage_mentions":""),
        response_type: "code",
        state,
      }))
        url.searchParams.set(k, v);
      return json({ url: url.toString() }, 200, {
        "Set-Cookie": `growth_oauth=${session}; Path=/oauth; HttpOnly; SameSite=Lax; Max-Age=600${u.protocol === "https:" ? "; Secure" : ""}`,
      });
    }
    if (path === "/api/connection" && req.method === "DELETE") {
      return json(await disconnectAccount(env));
    }
    const post = path.match(/^\/api\/posts\/([^/]+)$/);
    if (post && req.method === "POST")
      return json(await postAction(env, post[1], await body(req)));
    const rec = path.match(/^\/api\/reconcile\/([^/]+)$/);
    if (rec && req.method === "POST")
      return json(await reconcile(env, rec[1], await meta(env)));
    const reply = path.match(/^\/api\/replies\/([^/]+)$/);
    if (reply && req.method === "POST") {
      const replyContext = await activeAccount(env);
      const r = await one<{
        id: string;
        text: string;
        classification: string;
        suggestion: string | null;
      }>(
        env,
        "SELECT r.* FROM replies r JOIN posts p ON p.id=r.post_id WHERE r.id=? AND p.account_id IS ?",
        reply[1],
        (await activeAccount(env)).account_id,
      );
      if (!r) throw new Fault("reply_not_found", 404);
      const b = await body(req);
      if (b.action === "suggest") {
        const suggestion = await replySuggestion(env, r);
        const changed = await run(
          env,
          "UPDATE replies SET suggestion=?,status='review' WHERE id=? AND EXISTS(SELECT 1 FROM posts p WHERE p.id=replies.post_id AND p.account_id IS ?) AND (SELECT generation FROM account_context WHERE id=1)=?",
          suggestion,
          r.id,
          replyContext.account_id,
          replyContext.generation,
        );
        if (changed.meta.changes !== 1)
          throw new Fault("account_transition_conflict", 409);
        return json({ suggestion });
      }
      if (b.action === "approve") {
        const text = typeof b.text === "string" ? b.text : r.suggestion;
        if (!text || !quality(text).pass)
          throw new Fault("reply_quality_failed");
        const changed = await run(
          env,
          "UPDATE replies SET suggestion=?,status='approved_for_manual_response' WHERE id=? AND EXISTS(SELECT 1 FROM posts p WHERE p.id=replies.post_id AND p.account_id IS ?) AND (SELECT generation FROM account_context WHERE id=1)=?",
          text,
          r.id,
          replyContext.account_id,
          replyContext.generation,
        );
        if (changed.meta.changes !== 1)
          throw new Fault("account_transition_conflict", 409);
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
        "INSERT OR REPLACE INTO acquisition(id,start_date,end_date,campaign,metric,value,source,reported_at,suppressed,account_id) VALUES(?,?,?,?,?,?,?,?,?,?)",
        uuid(),
        b.start_date,
        b.end_date,
        b.campaign,
        b.metric,
        b.suppressed ? null : b.value,
        b.source,
        nowISO(),
        b.suppressed ? 1 : 0,
        (await activeAccount(env)).account_id,
      );
      return json({ imported: true, source: b.source });
    }
    throw new Fault("not_found", 404);
  }
  if (!["GET", "HEAD"].includes(req.method))
    throw new Fault("method_not_allowed", 405);
  if (!["/", "/index.html", "/app.js", "/styles.css", "/lab.js"].includes(path))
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
  async fetch(req: Request, original: Env) {
    const measurement = metered(original);
    const env = measurement.env;
    let response: Response;
    try {
      response = await handle(req, env);
    } catch (e) {
      const error = e instanceof Fault ? e.code : "internal_error";
      response = json({ error }, e instanceof Fault ? e.status : 500);
    }
    await measurement.flush().catch(() => {});
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-store");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "no-referrer");
    headers.set(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
    return new Response(response.body, { status: response.status, headers });
  },
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    const measurement = metered(env);
    ctx.waitUntil(
      tick(measurement.env)
        .then(async (result) => {
          if (
            result &&
            ("mode" in result || "paused" in result) &&
            _event?.scheduledTime
          )
            await labScheduled(
              measurement.env,
              new Date(_event.scheduledTime),
            ).catch(() => console.warn("lab_unavailable"));
        })
        .finally(() => measurement.flush()),
    );
  },
};
