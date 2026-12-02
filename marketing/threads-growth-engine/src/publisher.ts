import { activeAccount, assertPostAccount, zeroCost } from "./accounts";
import { tickCount } from "./free-tier";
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
} from "./types";
import { revisionHash, acquire, release, mediaSignature } from "./security";
import { quality, validateMedia } from "./content";
import { Meta, MetaError, meta, refresh } from "./meta";
import { retryAt, localDay } from "./schedule";
import {
  collectOne,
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
async function allowed(env: Env, p: Post) {
  await assertPostAccount(env, p);
  await checkPolicyApproval(env, p);
  const s = await settings(env);
  if (s.pause || !liveConfigured(env))
    throw new Fault("publishing_disabled", 409);
  if (p.approved_hash !== (await revisionHash(p)))
    throw new Fault("stale_approval", 409);
  const history = await rows<{ text: string }>(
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
  const media: Media[] = JSON.parse(p.media_json);
  if (media.length > (zeroCost(env) ? 4 : 20)) throw new Fault("media_count");
  for (const m of media) {
    if (!validateMedia(m)) throw new Fault("invalid_media");
    const registered = await one<Media>(
      env,
      "SELECT * FROM media WHERE key=? AND sha256=? AND approved=1",
      m.key,
      m.sha256,
    );
    if (!registered) throw new Fault("unregistered_media");
  }
  const day = localDay(new Date(p.scheduled_at));
  const published = await rows<Post>(
    env,
    "SELECT * FROM posts WHERE status IN ('published','publishing','ambiguous') AND id!=? AND account_id IS ? ORDER BY scheduled_at DESC LIMIT 10",
    p.id,
    p.account_id ?? null,
  );
  const same = published.filter(
    (x) => localDay(new Date(x.scheduled_at)) === day,
  );
  if (same.length >= s.dailyVolume) throw new Fault("daily_limit", 409);
  if (
    p.campaign_link &&
    same.filter((x) => x.campaign_link).length >= s.linkTarget
  )
    throw new Fault("promotional_limit", 409);
  const recent = published.some(
    (x) =>
      x.published_at && Date.parse(x.published_at) > Date.now() - 45 * 60000,
  );
  if (recent) throw new Fault("spacing_limit", 409);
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
export async function processPost(env: Env, p: Post, api: Meta) {
  let irreversible = false;
  try {
    await assertPostAccount(env, p, api.userId);
    await allowed(env, p);
    if (Date.parse(p.scheduled_at) > Date.now()) return;
    if (!p.container_id) {
      const q = await api.quota();
      if (
        !q.data?.[0]?.config ||
        q.data[0].quota_usage >= q.data[0].config.quota_total
      )
        throw new Fault("publishing_quota", 429);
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
          const save = await run(
            env,
            "UPDATE posts SET children_json=?,next_attempt_at=?,polls=? WHERE id=? AND lease_owner=? AND approved_hash=? AND lease_until>? AND status IN ('approved','processing')",
            JSON.stringify(children),
            new Date(Date.now() + 60000).toISOString(),
            p.polls,
            p.id,
            p.lease_owner,
            p.approved_hash,
            nowISO(),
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
      const saved = await run(
        env,
        "UPDATE posts SET container_id=?,status='processing',next_attempt_at=?,attempts=attempts+1 WHERE id=? AND lease_owner=? AND approved_hash=? AND lease_until>? AND status IN ('approved','processing')",
        c.id,
        new Date(Date.now() + 60000).toISOString(),
        p.id,
        p.lease_owner,
        p.approved_hash,
        nowISO(),
      );
      if (saved.meta.changes !== 1) throw new Fault("lease_lost");
      return;
    }
    const st = await api.status(p.container_id);
    if (st.status === "IN_PROGRESS") {
      if (p.polls >= 5) throw new Fault("media_processing_timeout");
      await run(
        env,
        "UPDATE posts SET polls=polls+1,next_attempt_at=? WHERE id=? AND lease_owner=?",
        new Date(Date.now() + 60000).toISOString(),
        p.id,
        p.lease_owner,
      );
      return;
    }
    if (st.status !== "FINISHED")
      throw new Fault("container_" + String(st.status));
    // Re-read settings/revision and atomically persist irreversible intent before network egress.
    const latest = await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id);
    if (!latest || latest.lease_owner !== p.lease_owner)
      throw new Fault("lease_lost");
    await allowed(env, latest);
    await reservePolicyCapacity(env, latest);
    const account = await activeAccount(env);
    await assertPostAccount(env, latest, api.userId);
    const transition = await run(
      env,
      "UPDATE posts SET status='publishing' WHERE id=? AND lease_owner=? AND status='processing' AND approved_hash=? AND lease_until>? AND json_extract((SELECT value FROM settings WHERE id=1),'$.pause')=0 AND (SELECT generation FROM account_context WHERE id=1)=? AND account_id IS ?",
      p.id,
      p.lease_owner,
      await revisionHash(latest),
      nowISO(),
      account.generation,
      p.account_id ?? null,
    );
    if (transition.meta.changes !== 1)
      throw new Fault("publish_transition_conflict");
    irreversible = true;
    const result = await api.publish(p.container_id);
    if (!result.id) throw new Fault("publish_response_unknown", 502);
    // Save remote identity before optional metadata fetch.
    const saved = await run(
      env,
      "UPDATE posts SET status='published',remote_id=?,published_at=?,last_error=NULL WHERE id=? AND lease_owner=? AND status='publishing'",
      result.id,
      nowISO(),
      p.id,
      p.lease_owner,
    );
    if (saved.meta.changes !== 1) throw new Fault("publish_save_conflict");
    irreversible = false;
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
    await event(env, "published", p.id, "success");
  } catch (e) {
    const code = e instanceof Fault ? e.code : "internal_error";
    if (irreversible) {
      await run(
        env,
        "UPDATE posts SET status='ambiguous',last_error=? WHERE id=? AND status='publishing'",
        code,
        p.id,
      );
      await event(env, "alert", p.id, "ambiguous_publication");
    } else {
      if (code === "spacing_limit") {
        const last = await one<{ published_at: string }>(
          env,
          "SELECT MAX(published_at) published_at FROM posts WHERE status='published' AND account_id IS ?",
        );
        await run(
          env,
          "UPDATE posts SET next_attempt_at=?,last_error=? WHERE id=? AND lease_owner=? AND approved_hash=? AND status IN ('approved','processing')",
          new Date(Date.parse(last!.published_at) + 45 * 60000).toISOString(),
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
    await run(
      env,
      "UPDATE posts SET lease_owner=NULL,lease_until=NULL WHERE id=? AND lease_owner=? AND status!='publishing'",
      p.id,
      p.lease_owner,
    );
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
export async function tick(env: Env) {
  if (zeroCost(env) && (await settings(env)).pause) {
    await run(
      env,
      "UPDATE posts SET status='ambiguous',last_error='interrupted_publish' WHERE status='publishing' AND (lease_until IS NULL OR lease_until<?)",
      nowISO(),
    );
    if (new Date().getUTCMinutes() === 0) await retention(env);
    return { paused: true };
  }
  const lock = await acquire(env, "tick", 55);
  if (!lock) return { busy: true };
  try {
    await run(
      env,
      "UPDATE posts SET status='ambiguous',last_error='interrupted_publish' WHERE status='publishing' AND (lease_until IS NULL OR lease_until<?)",
      nowISO(),
    );

    await retention(env);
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
      await refresh(env);
      const api = await meta(env);
      const due = await one<Post>(
        env,
        "SELECT * FROM posts WHERE status IN ('approved','processing') AND scheduled_at<=? AND next_attempt_at<=? AND account_id IS ? ORDER BY scheduled_at LIMIT 1",
        nowISO(),
        nowISO(),
        zeroCost(env) ? context.account_id : null,
      );
      if (due) {
        const p = await claim(env, due.id);
        if (p) await processPost(env, p, api);
        if (zeroCost(env)) return { processed: due.id };
      }
      if (new Date().getUTCMinutes() % 15 === 0) {
        await collectOne(env, api);
        if (!zeroCost(env)) await collectAccount(env, api);
      }
      if (new Date().getUTCMinutes() % 15 === 5) await collectReplies(env, api);
      if (new Date().getUTCMinutes() === 10) await collectAccount(env, api);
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
