import { beginMetaAudits, auditBatch, flushMetaAudits } from "./audit-buffer";
import { prepareTick, type PublicationView } from "./tick-context";
import { activeAccount, assertPostAccount, zeroCost } from "./accounts";
import { monitorProvider, assertProviderHealthy } from "./provider-monitor";
import {
  dayCapacity,
  publishIntent,
  pauseFor,
  criticalFailure,
  recoverUncertain,
  inventoryHealth,
} from "./live-safety";
import { checkPolicyApproval, reservePolicyCapacity } from "./policy";
import {
  Env,
  Post,
  Media,
  Fault,
  rows,
  one,
  run,
  settings,
  event,
  nowISO,
  uuid,
  hasRequestReads,
  primeRequestRead,
} from "./types";
import { revisionHash, acquire, release, mediaSignature } from "./security";
import { quality, validateMedia } from "./content";
import { Meta, MetaError, meta, refresh } from "./meta";
import { retryAt, localDay } from "./schedule";
import {
  collectOne,
  snapshotCandidate,
  collectReplies,
  collectAccount,
  weekly,
} from "./analytics";
import { generate } from "./ai";
export function liveConfigured(env: Env) {
  return (
    env.MODE === "LIVE" &&
    env.LIVE_PUBLISHING === "true" &&
    !!env.OWNER_LIVE_APPROVAL &&
    (zeroCost(env) || !!env.EXPECTED_THREADS_USER_ID) &&
    !!env.PUBLIC_ORIGIN?.startsWith("https://")
  );
}
async function preparationAllowed(env: Env, p: Post, view?: PublicationView) {
  await assertPostAccount(env, p);
  await checkPolicyApproval(env, p);
  const s = await settings(env);
  if (s.pause || !liveConfigured(env))
    throw new Fault("publishing_disabled", 409);
  if (p.approved_hash !== (await revisionHash(p)))
    throw new Fault("stale_approval", 409);
  const media: Media[] = JSON.parse(p.media_json);
  if (media.length > (zeroCost(env) ? 4 : 20)) throw new Fault("media_count");
  for (const m of media) {
    if (!validateMedia(m)) throw new Fault("invalid_media");
    const registered = view
      ? view.media.find(
          (x) => x.key === m.key && x.sha256 === m.sha256 && x.approved,
        )
      : await one<Media>(
          env,
          "SELECT * FROM media WHERE key=? AND sha256=? AND approved=1",
          m.key,
          m.sha256,
        );
    if (!registered) throw new Fault("unregistered_media");
  }
  const published = view
    ? view.recentPublishedAt
      ? [{ published_at: view.recentPublishedAt }]
      : []
    : await rows<Post>(
        env,
        "SELECT * FROM posts WHERE status='published' AND account_id IS ? AND published_at>? ORDER BY published_at DESC LIMIT 1",
        p.account_id ?? null,
        new Date(Date.now() - 45 * 60000).toISOString(),
      );
  const recent = published.some(
    (x) =>
      x.published_at && Date.parse(x.published_at) > Date.now() - 45 * 60000,
  );
  if (recent) throw new Fault("spacing_limit", 409);
}
async function allowed(env: Env, p: Post, view?: PublicationView) {
  await preparationAllowed(env, p, view);
  const history = view
    ? view.history.map((text) => ({ text }))
    : await rows<{ text: string }>(
        env,
        "SELECT text FROM posts WHERE id!=? AND status NOT IN ('cancelled','failed') AND account_id IS ? ORDER BY scheduled_at DESC LIMIT 100",
        p.id,
        p.account_id ?? null,
      );
  if (
    !quality(
      p.text,
      history.map((x) => x.text),
      p.category,
    ).pass
  )
    throw new Fault("quality_failed", 409);
  if (!view) {
    const capacity = await dayCapacity(env, p.account_id ?? null);
    if (capacity.n >= capacity.daily) throw new Fault("daily_limit", 409);
    if (p.campaign_link && capacity.links >= capacity.linked)
      throw new Fault("promotional_limit", 409);
  }
}
async function delivery(env: Env, m: Media) {
  const expires = Math.floor(Date.now() / 1000) + 3600;
  return `${env.PUBLIC_ORIGIN}/delivery/${m.key}?expires=${expires}&sha=${m.sha256}&sig=${await mediaSignature(env, m.key, m.sha256, expires)}`;
}
export async function claim(env: Env, id: string) {
  const owner = uuid();
  const p = await env.DB.prepare(
    "UPDATE posts SET lease_owner=?,lease_until=? WHERE id=? AND status IN ('approved','processing') AND (lease_until IS NULL OR lease_until<?) RETURNING *",
  )
    .bind(owner, new Date(Date.now() + 120000).toISOString(), id, nowISO())
    .first<Post>();
  return p;
}
export async function processPost(
  env: Env,
  p: Post,
  api: Meta,
  op?: { owner: string; view: PublicationView },
) {
  let irreversible = false,
    cleaned = false;
  const cleanup = () => [
    env.DB.prepare(
      "UPDATE posts SET lease_owner=NULL,lease_until=NULL WHERE id=? AND lease_owner=? AND status!='publishing'",
    ).bind(p.id, p.lease_owner),
    ...(op
      ? [
          env.DB.prepare(
            "DELETE FROM locks WHERE name='tick' AND owner=?",
          ).bind(op.owner),
        ]
      : []),
  ];
  const phaseWrite = async (statement: D1PreparedStatement) => {
    if (!op) return statement.run();
    const results = await auditBatch(env, [statement, ...cleanup()]);
    cleaned = true;
    return results[0];
  };
  try {
    if (
      op &&
      (op.view.postId !== p.id ||
        op.view.leaseOwner !== p.lease_owner ||
        op.view.approvedHash !== p.approved_hash ||
        op.owner !== p.lease_owner)
    )
      throw new Fault("dispatch_snapshot_mismatch", 409);
    await assertPostAccount(env, p, api.userId);
    const finalPhase =
      zeroCost(env) &&
      p.container_id &&
      p.ready_at &&
      Date.parse(p.ready_at) >= Date.now() - 10 * 60000 &&
      Date.parse(p.ready_at) <=
        (op ? Date.parse(op.view.observedAt) : Date.now());
    if (!zeroCost(env)) await allowed(env, p);
    else if (!finalPhase) await preparationAllowed(env, p, op?.view);
    if (Date.parse(p.scheduled_at) > Date.now()) return;
    if (!p.container_id) {
      if (zeroCost(env)) {
        const account = await activeAccount(env);
        const checkpoint = op
          ? op.view.quota
          : await one<{
              used: number;
              total: number;
              checked_at: string;
            }>(
              env,
              "SELECT * FROM meta_quota WHERE account_id=? AND generation=?",
              api.userId,
              account.generation,
            );
        if (
          !checkpoint ||
          Date.parse(checkpoint.checked_at) < Date.now() - 15 * 60000 ||
          Date.parse(checkpoint.checked_at) > Date.now()
        ) {
          const q = await api.quota();
          const item = q.data?.[0];
          if (
            !Number.isInteger(item?.quota_usage) ||
            item.quota_usage < 0 ||
            !Number.isInteger(item?.config?.quota_total) ||
            item.config.quota_total <= 0
          )
            throw new Fault("publishing_quota", 429);
          await phaseWrite(
            env.DB.prepare(
              "INSERT INTO meta_quota VALUES(?,?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET generation=excluded.generation,used=excluded.used,total=excluded.total,checked_at=excluded.checked_at",
            ).bind(
              api.userId,
              account.generation,
              item.quota_usage,
              item.config.quota_total,
              nowISO(),
            ),
          );
          return;
        }
        if (checkpoint.used >= checkpoint.total)
          throw new Fault("publishing_quota", 429);
      } else {
        const q = await api.quota();
        if (
          !q.data?.[0]?.config ||
          q.data[0].quota_usage >= q.data[0].config.quota_total
        )
          throw new Fault("publishing_quota", 429);
      }
      const media: Media[] = JSON.parse(p.media_json);
      let params: Record<string, string> = { media_type: "TEXT", text: p.text };
      if (media.length === 1)
        params = {
          media_type: "IMAGE",
          text: p.text,
          image_url: await delivery(env, media[0]),
          alt_text: media[0].alt,
        };
      if (media.length >= 2) {
        const children: { id: string; ready: boolean }[] = JSON.parse(
          p.children_json,
        ).map((x: any) =>
          typeof x === "string" ? { id: x, ready: false } : x,
        );
        const saveProgress = async () => {
          const save = await phaseWrite(
            env.DB.prepare(
              "UPDATE posts SET children_json=?,next_attempt_at=?,polls=? WHERE id=? AND lease_owner=? AND approved_hash=? AND lease_until>? AND status IN ('approved','processing')",
            ).bind(
              JSON.stringify(children),
              new Date(Date.now() + 60000).toISOString(),
              p.polls,
              p.id,
              p.lease_owner,
              p.approved_hash,
              nowISO(),
            ),
          );
          if (save.meta.changes !== 1) throw new Fault("lease_lost");
        };
        // One child creation or status probe per invocation. Resume from D1 next minute.
        if (children.length < media.length) {
          const m = media[children.length];
          const c = await api.create({
            media_type: "IMAGE",
            image_url: await delivery(env, m),
            alt_text: m.alt,
            is_carousel_item: "true",
          });
          if (!c.id) throw new Fault("missing_container");
          children.push({ id: c.id, ready: false });
          await saveProgress();
          return;
        }
        const pending = children.find((c) => !c.ready);
        if (pending) {
          const state = await api.status(pending.id);
          if (state.status === "IN_PROGRESS") {
            if (p.polls >= 5) throw new Fault("media_processing_timeout");
            p.polls++;
          } else if (state.status === "FINISHED") {
            pending.ready = true;
            p.polls = 0;
          } else throw new Fault("carousel_child_" + String(state.status));
          await saveProgress();
          return;
        }
        params = {
          media_type: "CAROUSEL",
          text: p.text,
          children: children.map((c) => c.id).join(","),
        };
      }
      const c = await api.create(params);
      if (!c.id) throw new Fault("missing_container");
      const saved = await phaseWrite(
        env.DB.prepare(
          "UPDATE posts SET container_id=?,ready_at=NULL,status='processing',next_attempt_at=?,attempts=attempts+1 WHERE id=? AND lease_owner=? AND approved_hash=? AND lease_until>? AND status IN ('approved','processing')",
        ).bind(
          c.id,
          new Date(Date.now() + 60000).toISOString(),
          p.id,
          p.lease_owner,
          p.approved_hash,
          nowISO(),
        ),
      );
      if (saved.meta.changes !== 1) throw new Fault("lease_lost");
      return;
    }
    if (!zeroCost(env) || !finalPhase) {
      const st = await api.status(p.container_id);
      if (st.status === "IN_PROGRESS") {
        if (p.polls >= 5) throw new Fault("media_processing_timeout");
        await phaseWrite(
          env.DB.prepare(
            "UPDATE posts SET polls=polls+1,next_attempt_at=? WHERE id=? AND lease_owner=?",
          ).bind(
            new Date(Date.now() + 60000).toISOString(),
            p.id,
            p.lease_owner,
          ),
        );
        return;
      }
      if (st.status !== "FINISHED")
        throw new Fault("container_" + String(st.status));
      if (zeroCost(env)) {
        await phaseWrite(
          env.DB.prepare(
            "UPDATE posts SET ready_at=? WHERE id=? AND container_id=? AND approved_hash=? AND lease_owner=? AND status='processing'",
          ).bind(
            nowISO(),
            p.id,
            p.container_id,
            p.approved_hash,
            p.lease_owner,
          ),
        );
        return;
      }
    }
    // Re-read settings/revision and atomically persist irreversible intent before network egress.
    const latest = op
      ? p
      : await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id);
    if (!latest || latest.lease_owner !== p.lease_owner)
      throw new Fault("lease_lost");
    await allowed(env, latest, op?.view);
    await reservePolicyCapacity(env, latest);
    const account = await activeAccount(env);
    await assertPostAccount(env, latest, api.userId);
    const provider =
      zeroCost(env) && env.PUBLISHER_EXECUTOR !== "github-actions"
        ? await assertProviderHealthy(env, latest.id, op?.view.providerHealth)
        : undefined;
    const reservedDay = await publishIntent(
      env,
      latest,
      new Date(),
      op ? provider : undefined,
    );
    if (localDay(new Date()) !== reservedDay) {
      await run(
        env,
        "UPDATE posts SET status='failed',last_error='publish_day_changed' WHERE id=? AND status='publishing'",
        p.id,
      );
      throw new Fault("publish_day_changed", 409);
    }
    irreversible = true;
    const result = await api.publish(p.container_id);
    if (!result.id) throw new Fault("publish_response_unknown", 502);
    // Save remote identity before optional metadata fetch.
    let saved;
    if (op) {
      const guard = uuid(),
        at = nowISO();
      const results = await auditBatch(env, [
        env.DB.prepare(
          "INSERT INTO operation_guards VALUES(?,CASE WHEN EXISTS(SELECT 1 FROM posts WHERE id=? AND lease_owner=? AND status='publishing' AND account_id IS ? AND approved_hash=?) THEN 1 ELSE 0 END)",
        ).bind(
          guard,
          p.id,
          p.lease_owner,
          p.account_id ?? null,
          p.approved_hash,
        ),
        env.DB.prepare(
          "UPDATE posts SET status='published',remote_id=?,published_at=?,last_error=NULL,lease_owner=NULL,lease_until=NULL WHERE id=? AND lease_owner=? AND status='publishing'",
        ).bind(result.id, at, p.id, p.lease_owner),
        env.DB.prepare("INSERT INTO events VALUES(?,?,?,?,?)").bind(
          uuid(),
          at,
          "published",
          p.id,
          "success",
        ),
        env.DB.prepare("DELETE FROM operation_guards WHERE id=?").bind(guard),
        env.DB.prepare("DELETE FROM locks WHERE name='tick' AND owner=?").bind(
          op.owner,
        ),
      ]);
      saved = results[1];
      cleaned = true;
    } else {
      saved = await run(
        env,
        "UPDATE posts SET status='published',remote_id=?,published_at=?,last_error=NULL WHERE id=? AND lease_owner=? AND status='publishing'",
        result.id,
        nowISO(),
        p.id,
        p.lease_owner,
      );
      if (saved.meta.changes !== 1) throw new Fault("publish_save_conflict");
    }
    if (saved.meta.changes !== 1) throw new Fault("publish_save_conflict");
    irreversible = false;
    if (!zeroCost(env))
      try {
        const info = await api.info(result.id);
        await run(
          env,
          "UPDATE posts SET permalink=? WHERE id=?",
          info.permalink || null,
          p.id,
        );
      } catch {
        await event(env, "metadata_pending", p.id, "permalink");
      }
    if (!op) await event(env, "published", p.id, "success");
  } catch (e) {
    const code = e instanceof Fault ? e.code : "internal_error";
    if (irreversible) {
      await run(
        env,
        "UPDATE posts SET status='ambiguous',last_error=? WHERE id=? AND status='publishing'",
        code,
        p.id,
      );
      await pauseFor(env, "ambiguous_publication");
      await event(env, "alert", p.id, "ambiguous_publication");
    } else {
      if (criticalFailure(code)) await pauseFor(env, code);
      if (code === "spacing_limit") {
        const last = await one<{ published_at: string }>(
          env,
          "SELECT MAX(at) published_at FROM (SELECT published_at at FROM posts WHERE status='published' AND account_id IS ? UNION ALL SELECT reserved_at at FROM publication_slots WHERE account_id IS ?)",
          p.account_id ?? null,
          p.account_id ?? null,
        );
        await run(
          env,
          "UPDATE posts SET next_attempt_at=?,last_error=? WHERE id=? AND lease_owner=? AND approved_hash=? AND status IN ('approved','processing')",
          new Date(
            Date.parse(last?.published_at || nowISO()) + 45 * 60000,
          ).toISOString(),
          code,
          p.id,
          p.lease_owner,
          p.approved_hash,
        );
        return;
      }
      const retry =
        (e instanceof MetaError && e.retryable) ||
        [
          "meta_transport_unknown",
          "publishing_quota",
          "spacing_limit",
        ].includes(code);
      const status =
        retry && p.attempts < 5
          ? p.container_id
            ? "processing"
            : "approved"
          : ["publishing_disabled"].includes(code)
            ? p.status
            : "failed";
      await run(
        env,
        "UPDATE posts SET status=?,last_error=?,attempts=attempts+1,next_attempt_at=? WHERE id=? AND lease_owner=? AND approved_hash=? AND status IN ('approved','processing')",
        status,
        code,
        retryAt(p.attempts + 1),
        p.id,
        p.lease_owner,
        p.approved_hash,
      );
      await event(
        env,
        status === "failed" ? "alert" : "post_error",
        p.id,
        code,
      );
    }
  } finally {
    if (!cleaned) {
      if (op) await auditBatch(env, cleanup());
      else
        await run(
          env,
          "UPDATE posts SET lease_owner=NULL,lease_until=NULL WHERE id=? AND lease_owner=? AND status!='publishing'",
          p.id,
          p.lease_owner,
        );
    }
  }
}
export async function reconcile(env: Env, id: string, api: Meta) {
  const p = await one<Post>(
    env,
    "SELECT * FROM posts WHERE id=? AND status='ambiguous'",
    id,
  );
  if (!p?.container_id) throw new Fault("not_reconcilable");
  await assertPostAccount(env, p, api.userId);
  const status = await api.status(p.container_id);
  if (status.status !== "PUBLISHED")
    return { resolved: false, status: status.status };
  const recent = await api.recent();
  const matches = (recent.data || []).filter(
    (x: any) =>
      x.text === p.text &&
      Date.parse(x.timestamp) >= Date.parse(p.scheduled_at) - 60000,
  );
  if (matches.length !== 1)
    return { resolved: false, status: "manual_review_required" };
  await run(
    env,
    "UPDATE posts SET status='published',remote_id=?,permalink=?,published_at=?,last_error=NULL WHERE id=? AND status='ambiguous'",
    matches[0].id,
    matches[0].permalink || null,
    new Date(matches[0].timestamp).toISOString(),
    id,
  );
  return { resolved: true };
}
export async function tick(env: Env, transport: typeof fetch = fetch) {
  if (!zeroCost(env)) return legacyTick(env, transport);
  const minute = new Date().getUTCMinutes();
  const actions = env.PUBLISHER_EXECUTOR === "github-actions";
  const monitoring = !actions && liveConfigured(env) && minute % 15 === 0;
  const state = await prepareTick(env, {
    acquire: !monitoring,
    claim: !monitoring && (actions || minute !== 5) && liveConfigured(env),
  });
  if (monitoring) {
    const health = await monitorProvider(env);
    return { monitor: true, valid: health?.valid ?? 0 };
  }
  if (state.paused) {
    if (actions || minute === 5) await retention(env);
    return { paused: true };
  }
  if (!state.held) return { busy: true };
  beginMetaAudits(env);
  let handedOff = false;
  try {
    if (!actions && minute === 5) {
      await inventoryHealth(env);
      await retention(env);
      return { maintenance: true };
    }
    const context = state.account;
    if (liveConfigured(env)) {
      if (await refresh(env, transport)) return { refreshed: true };
      if (state.post && state.view) {
        const api = await meta(env, transport);
        handedOff = true;
        await processPost(env, state.post, api, {
          owner: state.owner,
          view: state.view,
        });
        return { processed: state.post.id };
      }
      if (actions) {
        // Node has no Workers CPU ceiling. Keep only the existing real-metric collectors.
        const api = await meta(env, transport);
        const candidate = await snapshotCandidate(env, context.account_id);
        if (candidate?.remote_id) await collectOne(env, api, candidate);
        await collectAccount(env, api);
        await inventoryHealth(env);
        await retention(env);
        if (minute < 15) await collectReplies(env, api);
      }
      const minute = new Date().getUTCMinutes();
      if (!actions && new Date().getUTCHours() === 13 && minute === 25) {
        await weekly(env);
        return { weekly: true };
      }
      if (!actions && minute === 10) {
        const last = await one<{ observed_at: string }>(
          env,
          "SELECT observed_at FROM account_snapshots WHERE account_id IS ? ORDER BY observed_at DESC LIMIT 1",
          context.account_id,
        );
        if (last && Date.parse(last.observed_at) > Date.now() - 86400000)
          return { accountInsights: false };
        await collectAccount(env, await meta(env, transport));
        return { accountInsights: true };
      }
      if (!actions && minute % 15 === 10) {
        const candidate = await snapshotCandidate(env, context.account_id);
        if (candidate?.remote_id) {
          await collectOne(env, await meta(env, transport), candidate);
          return { postInsights: true };
        }
        // No mature snapshot: use this reachable cron slot for one deferred permalink.
      }
      if (!actions && minute % 15 === 5) {
        const hasPosts = await one(
          env,
          "SELECT id FROM posts WHERE status='published' AND account_id IS ? AND published_at>? LIMIT 1",
          context.account_id,
          new Date(Date.now() - 7 * 86400000).toISOString(),
        );
        if (hasPosts) await collectReplies(env, await meta(env, transport));
        return { replies: !!hasPosts };
      }
      const pending = await one<Post>(
        env,
        "SELECT * FROM posts WHERE status='published' AND remote_id IS NOT NULL AND permalink IS NULL AND account_id IS ? ORDER BY published_at LIMIT 1",
        context.account_id,
      );
      if (pending) {
        const info = await (
          await meta(env, transport)
        ).info(pending.remote_id!);
        if (
          info.id === pending.remote_id &&
          typeof info.permalink === "string" &&
          /^https:\/\/(www\.)?threads\.(net|com)\//.test(info.permalink)
        )
          await run(
            env,
            "UPDATE posts SET permalink=? WHERE id=? AND remote_id=? AND status='published'",
            info.permalink,
            pending.id,
            pending.remote_id,
          );
        return { metadata: true };
      }
    }
    if (!actions && new Date().getUTCHours() === 13 && minute === 25)
      await weekly(env);
    return { mode: env.MODE || "REVIEW" };
  } catch (error) {
    const code = error instanceof Fault ? error.code : "tick_failed";
    if (criticalFailure(code, false)) await pauseFor(env, code);
    await event(env, "alert", null, code);
    return { error: code };
  } finally {
    if (!handedOff) {
      await auditBatch(env, [
        ...(state.post
          ? [
              env.DB.prepare(
                "UPDATE posts SET lease_owner=NULL,lease_until=NULL WHERE id=? AND lease_owner=? AND status!='publishing'",
              ).bind(state.post.id, state.owner),
            ]
          : []),
        env.DB.prepare("DELETE FROM locks WHERE name='tick' AND owner=?").bind(
          state.owner,
        ),
      ]);
    } else await flushMetaAudits(env);
  }
}
async function legacyTick(env: Env, transport: typeof fetch = fetch) {
  if (zeroCost(env) && hasRequestReads(env)) {
    const [s, a, c] = await env.DB.batch([
      env.DB.prepare("SELECT value FROM settings WHERE id=1"),
      env.DB.prepare("SELECT * FROM account_context WHERE id=1"),
      env.DB.prepare("SELECT * FROM credentials WHERE id=1"),
    ]);
    if (s.results[0])
      primeRequestRead(
        env,
        "settings",
        JSON.parse((s.results[0] as any).value),
      );
    primeRequestRead(env, "account", a.results[0] ?? null);
    primeRequestRead(env, "credentials", c.results[0] ?? null);
  }
  if (zeroCost(env)) {
    await recoverUncertain(env);
    if (liveConfigured(env) && new Date().getUTCMinutes() % 15 === 0) {
      const health = await monitorProvider(env);
      return { monitor: true, valid: health?.valid ?? 0 };
    }
  }
  if (zeroCost(env) && (await settings(env)).pause) {
    if (new Date().getUTCMinutes() === 5) await retention(env);
    return { paused: true };
  }
  const lock = await acquire(env, "tick", 55);
  if (!lock) return { busy: true };
  try {
    if (!zeroCost(env)) await recoverUncertain(env);

    if (!zeroCost(env) || new Date().getUTCMinutes() === 5) {
      await inventoryHealth(env);
      await retention(env);
      if (zeroCost(env)) return { maintenance: true };
    }
    const s = await settings(env);
    await run(
      env,
      "UPDATE posts SET status='missed',last_error='schedule_expired' WHERE status IN ('approved','processing') AND scheduled_at<? AND (lease_until IS NULL OR lease_until<?)",
      new Date(Date.now() - 2 * 3600000).toISOString(),
      nowISO(),
    );
    if (s.pause) return { paused: true };
    const context = await activeAccount(env);
    if (liveConfigured(env)) {
      if ((await refresh(env, transport)) && zeroCost(env))
        return { refreshed: true };
      const due = await one<Post>(
        env,
        "SELECT * FROM posts WHERE status IN ('approved','processing') AND scheduled_at<=? AND next_attempt_at<=? AND account_id IS ? ORDER BY scheduled_at LIMIT 1",
        nowISO(),
        nowISO(),
        zeroCost(env) ? context.account_id : null,
      );
      if (due) {
        const api = await meta(env, transport);
        const p = await claim(env, due.id);
        if (p) await processPost(env, p, api);
        if (zeroCost(env)) return { processed: due.id };
      }
      if (zeroCost(env)) {
        const minute = new Date().getUTCMinutes();
        if (new Date().getUTCHours() === 13 && minute === 25) {
          await weekly(env);
          return { weekly: true };
        }
        if (minute === 10) {
          const last = await one<{ observed_at: string }>(
            env,
            "SELECT observed_at FROM account_snapshots WHERE account_id IS ? ORDER BY observed_at DESC LIMIT 1",
            context.account_id,
          );
          if (last && Date.parse(last.observed_at) > Date.now() - 86400000)
            return { accountInsights: false };
          await collectAccount(env, await meta(env, transport));
          return { accountInsights: true };
        }
        if (minute % 15 === 10) {
          const candidate = await snapshotCandidate(env, context.account_id);
          if (candidate?.remote_id) {
            await collectOne(env, await meta(env, transport), candidate);
            return { postInsights: true };
          }
          // No mature snapshot: use this reachable cron slot for one deferred permalink.
        }
        if (minute % 15 === 5) {
          const hasPosts = await one(
            env,
            "SELECT id FROM posts WHERE status='published' AND account_id IS ? AND published_at>? LIMIT 1",
            context.account_id,
            new Date(Date.now() - 7 * 86400000).toISOString(),
          );
          if (hasPosts) await collectReplies(env, await meta(env, transport));
          return { replies: !!hasPosts };
        }
        const pending = await one<Post>(
          env,
          "SELECT * FROM posts WHERE status='published' AND remote_id IS NOT NULL AND permalink IS NULL AND account_id IS ? ORDER BY published_at LIMIT 1",
          context.account_id,
        );
        if (pending) {
          const info = await (
            await meta(env, transport)
          ).info(pending.remote_id!);
          if (
            info.id === pending.remote_id &&
            typeof info.permalink === "string" &&
            /^https:\/\/(www\.)?threads\.(net|com)\//.test(info.permalink)
          )
            await run(
              env,
              "UPDATE posts SET permalink=? WHERE id=? AND remote_id=? AND status='published'",
              info.permalink,
              pending.id,
              pending.remote_id,
            );
          return { metadata: true };
        }
      } else {
        const api = await meta(env, transport);
        if (new Date().getUTCMinutes() % 15 === 0) {
          await collectOne(env, api);
          if (!zeroCost(env)) await collectAccount(env, api);
        }
        if (new Date().getUTCMinutes() % 15 === 5)
          await collectReplies(env, api);
        if (new Date().getUTCMinutes() === 10) await collectAccount(env, api);
      }
    }
    if (
      !zeroCost(env) ||
      (new Date().getUTCHours() === 13 && new Date().getUTCMinutes() === 25)
    )
      await weekly(env);
    if (!zeroCost(env) && s.autoGenerate && new Date().getUTCMinutes() === 7)
      await generate(env, 1);
    return { mode: env.MODE || "REVIEW" };
  } catch (e) {
    const code = e instanceof Fault ? e.code : "tick_failed";
    if (criticalFailure(code, false)) await pauseFor(env, code);
    await event(env, "alert", null, code);
    return { error: code };
  } finally {
    await release(env, "tick", lock);
  }
}

export async function retention(env: Env) {
  await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM oauth_states WHERE hash IN (SELECT hash FROM oauth_states WHERE expires_at<? LIMIT 100)",
    ).bind(nowISO()),
    env.DB.prepare(
      "DELETE FROM events WHERE id IN (SELECT id FROM events WHERE at<? LIMIT 100)",
    ).bind(new Date(Date.now() - 30 * 86400000).toISOString()),
    env.DB.prepare(
      "DELETE FROM replies WHERE id IN (SELECT id FROM replies WHERE observed_at<? LIMIT 100)",
    ).bind(new Date(Date.now() - 90 * 86400000).toISOString()),
  ]);
}
