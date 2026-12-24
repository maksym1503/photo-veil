import {
  type Env,
  type Media,
  type Post,
  Fault,
  APP_STORE,
  rows,
  nowISO,
  uuid,
} from "./types";
import { activeAccount } from "./accounts";
import { revisionHash, contentHash, hash } from "./security";
import { quality, validateMedia, campaignLink } from "./content";
import { FEATURE_FACTS } from "./exchange";
import { localDay } from "./schedule";
export interface VisualReplacement {
  target_id: string;
  target_revision: string;
  text: string;
  category: string;
  feature_refs: string[];
  media_keys: string[];
}
export interface VisualBatch {
  version: 1;
  id: string;
  account_id: string;
  generation: number;
  created_at: string;
  media: (Media & {
    feature_refs: string[];
    sources: string[];
    poster?: string;
  })[];
  replacements: VisualReplacement[];
  source_digest?: string;
  excluded_targets?: { target_id: string; reason: string }[];
}
export function visualMix(
  posts: Pick<
    Post,
    "status" | "scheduled_at" | "media_json" | "campaign_link"
  >[],
  at = Date.now(),
) {
  const upcoming = posts.filter(
    (p) =>
      ["approved", "processing"].includes(p.status) &&
      Date.parse(p.scheduled_at) > at,
  );
  const days: Record<string, { posts: number; visual: number; links: number }> =
    {};
  let visual = 0;
  for (const p of upcoming) {
    const d = (days[localDay(new Date(p.scheduled_at))] ??= {
      posts: 0,
      visual: 0,
      links: 0,
    });
    d.posts++;
    d.links += p.campaign_link ? 1 : 0;
    const media = JSON.parse(p.media_json);
    if (media.length) {
      visual++;
      d.visual++;
    }
  }
  return {
    total: upcoming.length,
    visual,
    text: upcoming.length - visual,
    ratio: upcoming.length ? visual / upcoming.length : null,
    days,
  };
}
async function load(env: Env) {
  const r = await env.ASSETS.fetch(
    new Request(
      new URL(
        "/visual-review/batch.json",
        env.PUBLIC_ORIGIN || "https://assets.local",
      ),
    ),
  );
  if (!r.ok) throw new Fault("visual_batch_unavailable", 404);
  const raw = await r.text();
  if (new TextEncoder().encode(raw).length > 256000)
    throw new Fault("visual_batch_size");
  const b = JSON.parse(raw) as VisualBatch;
  if (
    b.version !== 1 ||
    !/^visual-[a-zA-Z0-9-]+$/.test(b.id) ||
    !Array.isArray(b.media) ||
    b.media.length > 60 ||
    !Array.isArray(b.replacements) ||
    b.replacements.length > 45 ||
    new Set(b.replacements.map((x) => x.target_id)).size !==
      b.replacements.length ||
    new Set(b.media.map((x) => x.key)).size !== b.media.length
  )
    throw new Fault("visual_batch_invalid");
  for (const m of b.media)
    if (
      !validateMedia({ ...m, approved: true }) ||
      !Array.isArray(m.sources) ||
      !m.sources.length
    )
      throw new Fault("visual_media_invalid");
  return { batch: b, digest: await hash(raw) };
}
export function visualExclusion(
  p: Post | undefined,
  at = Date.now(),
): string | null {
  if (!p) return null;
  if (p.status === "published") return "published";
  if (p.remote_id || ["publishing", "ambiguous"].includes(p.status))
    return "in_flight";
  if (Date.parse(p.scheduled_at) <= at + 300000) return "elapsed";
  if (p.status === "processing" || p.container_id || p.lease_owner)
    return "in_flight";
  return null;
}
function reviewCalendar(posts: Post[], at: string) {
  return posts
    .filter(
      (p) =>
        ["approved", "processing"].includes(p.status) && p.scheduled_at > at,
    )
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((p) =>
      Object.fromEntries(calendarFields.map((k) => [k, (p as any)[k] ?? null])),
    );
}
function dailyCoverage(posts: Post[], at: number) {
  const days = visualMix(posts, at).days,
    today = localDay(new Date(at));
  if (days[today])
    for (const p of posts)
      if (
        p.status === "published" &&
        localDay(new Date(p.published_at || p.scheduled_at)) === today
      ) {
        days[today].posts++;
        days[today].visual += JSON.parse(p.media_json).length ? 1 : 0;
        days[today].links += p.campaign_link ? 1 : 0;
      }
  return days;
}
async function appliedReplacement(
  batch: VisualBatch,
  sourceDigest: string,
  p: Post | undefined,
  r: VisualReplacement,
) {
  if (!p) return false;
  const source = JSON.parse(p.source_json || "{}");
  const approval = source.visual_batch;
  return (
    !!approval &&
    approval.id === batch.id &&
    (approval.source_digest || approval.digest) === sourceDigest &&
    p.text === r.text &&
    p.category === r.category &&
    JSON.stringify(source.feature_refs) === JSON.stringify(r.feature_refs) &&
    p.media_json ===
      JSON.stringify(
        r.media_keys.map((key) => ({
          ...batch.media.find((m) => m.key === key)!,
          approved: true,
        })),
      ) &&
    p.approved_hash === (await revisionHash(p))
  );
}
async function applied(batch: VisualBatch, digest: string, posts: Post[]) {
  if (!batch.replacements.length) return false;
  const already = await Promise.all(
    batch.replacements.map((r) =>
      appliedReplacement(
        batch,
        digest,
        posts.find((p) => p.id === r.target_id),
        r,
      ),
    ),
  );
  return already.every(Boolean);
}
export async function visualReview(env: Env) {
  const context = await activeAccount(env);
  const loaded = await load(env);
  const base = loaded.batch;
  const sourceDigest = base.source_digest || loaded.digest;
  let batch = base;
  if (
    !context.reviewed ||
    batch.account_id !== context.account_id ||
    batch.generation !== context.generation
  )
    throw new Fault("visual_account_mismatch", 409);
  const posts = await rows<Post>(
    env,
    "SELECT * FROM posts WHERE account_id IS ? ORDER BY scheduled_at",
    context.account_id,
  );
  const at = Date.now();
  const excluded = [...(base.excluded_targets || [])];
  const retained = base.replacements.filter((r) => {
    const reason = visualExclusion(
      posts.find((p) => p.id === r.target_id),
      at,
    );
    if (reason) {
      excluded.push({ target_id: r.target_id, reason });
      return false;
    }
    return true;
  });
  batch = { ...base, replacements: retained };
  const digest = await hash(
    JSON.stringify({
      version: 2,
      source_digest: loaded.digest,
      replacements: retained,
      calendar: reviewCalendar(posts, new Date(at).toISOString()),
    }),
  );
  const conflicts: string[] = [];
  const planned = posts.map((p) => ({ ...p }));
  for (const r of batch.replacements) {
    const p = planned.find((p) => p.id === r.target_id);
    if (
      !p ||
      p.status !== "approved" ||
      (!(await appliedReplacement(batch, sourceDigest, p, r)) &&
        (p.approved_hash !== r.target_revision ||
          (await revisionHash(p)) !== r.target_revision)) ||
      Date.parse(p.scheduled_at) <= Date.now() + 300000 ||
      p.lease_owner ||
      p.container_id ||
      p.remote_id
    ) {
      conflicts.push(r.target_id);
      continue;
    }
    p.text = r.text;
    p.media_json = JSON.stringify(
      r.media_keys.map((key) => {
        const m = batch.media.find((m) => m.key === key);
        if (!m) throw new Fault("visual_missing_asset");
        return { ...m, approved: true };
      }),
    );
  }
  const performance = await rows<any>(
    env,
    "SELECT p.id,p.text,p.category,p.media_json,p.permalink,s.window_hours,s.metrics_json,s.observed_at FROM posts p JOIN snapshots s ON s.post_id=p.id WHERE p.account_id IS ? ORDER BY s.observed_at DESC LIMIT 300",
    context.account_id,
  );
  const activated = await applied(batch, sourceDigest, posts);
  const active = visualMix(posts, at),
    proposed = visualMix(planned, at);
  const daily = dailyCoverage(planned, at);
  const shortfall =
    proposed.ratio !== null && proposed.ratio < 0.7
      ? Math.max(0, Math.ceil(proposed.total * 0.7) - proposed.visual)
      : 0;
  const coverageWarning = shortfall
    ? `${proposed.visual}/${proposed.total} upcoming posts have media (${(proposed.ratio! * 100).toFixed(1)}%): ${shortfall} below the original 70% target after exclusions. Remaining captions and visuals are preserved; nothing is remapped.`
    : null;
  const pruningCoverageException =
    excluded.length > 0 &&
    conflicts.length === 0 &&
    proposed.visual >= active.visual;
  return {
    batch,
    digest,
    activated,
    source_digest: sourceDigest,
    excluded,
    active,
    proposed,
    daily,
    coverage_warning: coverageWarning,
    pruning_coverage_exception: pruningCoverageException,
    can_activate: retained.length > 0 && conflicts.length === 0 && !activated,
    conflicts: activated ? [] : conflicts,
    performance,
    approval_state: activated
      ? "approved"
      : retained.length
        ? "unreviewed"
        : "nothing_remaining",
    current_posts: posts,
  };
}
function campaign(text: string, previous: string | null) {
  const links = text.match(/https?:\/\/[^\s)]+/gi) || [];
  const link = links[0] || null;
  if (links.length > 1 || link !== previous)
    throw new Fault("visual_campaign_changed", 409);
  if (link && campaignLink(link === APP_STORE ? undefined : link) !== link)
    throw new Fault("visual_campaign_invalid", 409);
  return link;
}
const calendarFields = [
  "id",
  "status",
  "text",
  "media_json",
  "scheduled_at",
  "campaign_link",
  "account_id",
  "approved_hash",
  "lease_owner",
  "lease_until",
  "container_id",
  "remote_id",
  "category",
];
export async function activateVisuals(env: Env, input: any) {
  if (
    typeof input?.review_reference !== "string" ||
    input.review_reference.trim().length < 12
  )
    throw new Fault("visual_owner_review_required", 403);
  const review = await visualReview(env);
  const { batch, digest } = review;
  if (input.batch_id !== batch.id)
    throw new Fault("visual_gallery_revision_changed", 409);
  if (!batch.replacements.length)
    throw new Fault("visual_no_remaining_targets", 409);
  if (review.activated)
    return {
      activated: 0,
      replayed: true,
      digest,
      account_id: batch.account_id,
    };
  if (input.digest !== digest)
    throw new Fault("visual_gallery_revision_changed", 409);
  if (review.conflicts.length)
    throw new Fault("visual_targets_changed_refresh_gallery", 409);
  if (
    review.proposed.ratio === null ||
    (review.proposed.ratio < 0.7 && !review.pruning_coverage_exception) ||
    Object.values(review.daily).some(
      (d) => d.visual < 2 || d.posts > 3 || d.links > 1,
    )
  )
    throw new Fault("visual_calendar_targets_not_met", 409);
  const selected = new Set(batch.replacements.map((r) => r.target_id));
  const history = review.current_posts
    .filter(
      (p) => !selected.has(p.id) && !["cancelled", "failed"].includes(p.status),
    )
    .map((p) => p.text);
  const statements: D1PreparedStatement[] = [];
  const guard = uuid(),
    at = nowISO();
  const calendar = reviewCalendar(review.current_posts, at);
  const sqlCalendar =
    "SELECT json_group_array(json_object(" +
    calendarFields.map((k) => "'" + k + "'," + k).join(",") +
    ")) FROM (SELECT * FROM posts WHERE account_id IS ? AND status IN ('approved','processing') AND scheduled_at>? ORDER BY id)";
  statements.push(
    env.DB.prepare(
      "INSERT INTO operation_guards VALUES(?,CASE WHEN (" +
        sqlCalendar +
        ")=? THEN 1 ELSE 0 END)",
    ).bind(guard + ":calendar", batch.account_id, at, JSON.stringify(calendar)),
  );
  // Check hosted bytes before the transaction; no existing queue row is touched during preview.
  for (const m of batch.media) {
    const r = await env.ASSETS.fetch(
      new Request(new URL("/media/" + m.key, env.PUBLIC_ORIGIN)),
    );
    if (!r.ok) throw new Fault("visual_asset_not_hosted");
    const bytes = await r.arrayBuffer();
    const actual = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    )
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("");
    if (bytes.byteLength !== m.bytes || actual !== m.sha256)
      throw new Fault("visual_asset_digest_mismatch");
  }
  // Only assets actually shown in replacement previews gain approval.
  const usedKeys = new Set(batch.replacements.flatMap((r) => r.media_keys));
  const usedMedia = batch.media.filter((m) => usedKeys.has(m.key));
  // Multi-row registration stays below D1's 100-parameter limit.
  for (let i = 0; i < usedMedia.length; i += 9) {
    const part = usedMedia.slice(i, i + 9);
    statements.push(
      env.DB.prepare(
        "INSERT INTO media(key,sha256,mime,bytes,width,height,alt,approved) VALUES " +
          part.map(() => "(?,?,?,?,?,?,?,1)").join(",") +
          " ON CONFLICT(key) DO UPDATE SET sha256=excluded.sha256,mime=excluded.mime,bytes=excluded.bytes,width=excluded.width,height=excluded.height,alt=excluded.alt,approved=1 WHERE media.sha256=excluded.sha256",
      ).bind(
        ...part.flatMap((m) => [
          m.key,
          m.sha256,
          m.mime,
          m.bytes,
          m.width,
          m.height,
          m.alt,
        ]),
      ),
    );
    statements.push(
      env.DB.prepare(
        "INSERT INTO operation_guards VALUES(?,CASE WHEN changes()=? THEN 1 ELSE 0 END)",
      ).bind(guard + ":media:" + i, part.length),
    );
  }
  for (const r of batch.replacements) {
    const old = review.current_posts.find((p) => p.id === r.target_id)!;
    if (
      !Array.isArray(r.feature_refs) ||
      r.feature_refs.some((f) => !(f in FEATURE_FACTS)) ||
      !r.media_keys.length ||
      r.media_keys.length > 4
    )
      throw new Fault("visual_feature_invalid");
    const media = r.media_keys.map((key) => ({
      ...batch.media.find((m) => m.key === key)!,
      approved: true,
    }));
    if (
      media.some((m) => !validateMedia(m)) ||
      (media.length > 1 && media.some((m) => m.mime === "video/mp4"))
    )
      throw new Fault("visual_media_invalid");
    const q = quality(r.text, history, r.category);
    if (!q.pass)
      throw new Fault("visual_quality_failed:" + q.issues.join(","), 409);
    history.push(r.text);
    const link = campaign(r.text, old.campaign_link);
    const next = {
      ...old,
      text: r.text,
      media_json: JSON.stringify(media),
      campaign_link: link,
    };
    const revision = await revisionHash(next);
    const source = {
      ...JSON.parse(old.source_json || "{}"),
      feature_refs: r.feature_refs,
      visual_batch: {
        id: batch.id,
        digest,
        source_digest: review.source_digest,
        excluded_targets: review.excluded,
        coverage_warning: review.coverage_warning,
        target_revision: r.target_revision,
        review_reference: input.review_reference,
        reviewed_at: at,
        sources: media.flatMap((m) => m.sources),
      },
    };
    statements.push(
      env.DB.prepare(
        "UPDATE posts SET text=?,media_json=?,category=?,campaign_link=?,topic=?,hook=?,hook_type='demonstration',style='conversational',content_hash=?,quality_json=?,approved_hash=?,source_json=?,strategy_version='visual-first-v1' WHERE id=? AND status='approved' AND approved_hash=? AND text=? AND media_json=? AND scheduled_at=? AND campaign_link IS ? AND account_id IS ? AND category=? AND container_id IS NULL AND remote_id IS NULL AND (lease_until IS NULL OR lease_until<?) AND scheduled_at>? AND EXISTS(SELECT 1 FROM account_context WHERE id=1 AND reviewed=1 AND generation=? AND account_id=?)",
      ).bind(
        r.text,
        next.media_json,
        r.category,
        link,
        r.feature_refs.join(","),
        r.text.split(/[.!?]/)[0].slice(0, 120),
        await contentHash(r.text),
        JSON.stringify(q),
        revision,
        JSON.stringify(source),
        old.id,
        r.target_revision,
        old.text,
        old.media_json,
        old.scheduled_at,
        old.campaign_link,
        old.account_id,
        old.category,
        at,
        new Date(Date.now() + 300000).toISOString(),
        batch.generation,
        batch.account_id,
      ),
    );
    statements.push(
      env.DB.prepare(
        "INSERT INTO operation_guards VALUES(?,CASE WHEN changes()=1 THEN 1 ELSE 0 END)",
      ).bind(guard + ":" + old.id),
    );
  }
  statements.push(
    env.DB.prepare("DELETE FROM operation_guards WHERE id LIKE ?").bind(
      guard + ":%",
    ),
  );
  statements.push(
    env.DB.prepare("INSERT INTO events VALUES(?,?,?,?,?)").bind(
      uuid(),
      at,
      "visual_review",
      batch.id,
      "activated:" + digest + ":" + input.review_reference,
    ),
  );
  if (input.validate_only === true)
    return {
      validated: batch.replacements.length,
      assets: batch.media.length,
      digest,
      approved: false,
      activation_performed: false,
    };
  try {
    await env.DB.batch(statements);
  } catch {
    throw new Fault("visual_activation_conflict_no_changes", 409);
  }
  return {
    activated: batch.replacements.length,
    replayed: false,
    digest,
    account_id: batch.account_id,
    unchanged_schedule: true,
  };
}
