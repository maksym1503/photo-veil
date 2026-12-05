import type { ProviderHealth } from "./provider-monitor";
import {
  Env,
  Post,
  Fault,
  one,
  run,
  settings,
  event,
  nowISO,
  uuid,
} from "./types";
import { activeAccount, zeroCost } from "./accounts";
import { localDay, easternClock } from "./schedule";
import { revisionHash } from "./security";

export async function pauseFor(env: Env, reason: string) {
  const previous = await settings(env);
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.pause',json('true'),'$.pauseReason',?) WHERE id=1",
    reason,
  );
  if (!previous.pause || (previous as any).pauseReason !== reason)
    await event(env, "alert", null, reason);
}
export function criticalFailure(code: string, publishing = true) {
  return (
    (publishing || !["meta_10", "meta_200"].includes(code)) &&
    [
      "threads_not_connected",
      "token_expired",
      "token_decryption_failed",
      "encryption_key_missing",
      "account_mismatch",
      "post_account_mismatch",
      "invalid_schedule_clock",
      "publish_transition_conflict",
      "publish_day_changed",
      "ambiguous_publication",
      "stale_approval",
      "meta_190",
      "meta_10",
      "meta_200",
      "oauth_token_exchange_failed",
    ].includes(code)
  );
}
export async function dayCapacity(
  env: Env,
  account: string | null,
  at = new Date(),
) {
  const s = await settings(env);
  const limits = {
    daily: zeroCost(env) ? Math.min(s.dailyVolume, 3) : s.dailyVolume,
    linked: zeroCost(env) ? Math.min(s.linkTarget, 1) : s.linkTarget,
  };
  const count = await one<{ n: number; links: number }>(
    env,
    "SELECT count(*) n,COALESCE(sum(linked),0) links FROM publication_slots WHERE account_id IS ? AND local_day=?",
    account,
    localDay(at),
  );
  return { ...limits, n: count!.n, links: count!.links, day: localDay(at) };
}
/** Reserve capacity and irreversible intent in one D1 transaction. No slot is released on uncertainty. */
export async function publishIntent(
  env: Env,
  p: Post,
  at = new Date(),
  health?: ProviderHealth,
) {
  const clock = easternClock(at),
    day = clock.day;
  if (clock.minuteOfDay >= 1438) throw new Fault("day_boundary_guard", 409);
  const account = await activeAccount(env);
  if (
    zeroCost(env) &&
    (!account.reviewed ||
      !account.account_id ||
      account.account_id !== p.account_id)
  )
    throw new Fault("post_account_mismatch", 409);
  const s = await settings(env);
  const cap = zeroCost(env)
    ? {
        day,
        daily: Math.min(s.dailyVolume, 3),
        linked: Math.min(s.linkTarget, 1),
      }
    : await dayCapacity(env, p.account_id ?? null, at);
  if ("n" in cap && cap.n >= cap.daily) throw new Fault("daily_limit", 409);
  if ("links" in cap && p.campaign_link && cap.links >= cap.linked)
    throw new Fault("promotional_limit", 409);
  const guard = uuid(),
    now = at.toISOString(),
    linked = p.campaign_link ? 1 : 0;
  const revision = await revisionHash(p);
  try {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO operation_guards VALUES(?,CASE WHEN (SELECT count(*) FROM publication_slots WHERE account_id IS ? AND local_day=?)<MIN(?,json_extract((SELECT value FROM settings WHERE id=1),'$.dailyVolume')) AND (?=0 OR (SELECT COALESCE(sum(linked),0) FROM publication_slots WHERE account_id IS ? AND local_day=?)<MIN(?,json_extract((SELECT value FROM settings WHERE id=1),'$.linkTarget'))) AND EXISTS(SELECT 1 FROM posts WHERE id=? AND lease_owner=? AND status='processing' AND approved_hash=? AND lease_until>? AND account_id IS ? AND text=? AND media_json=? AND scheduled_at=? AND campaign_link IS ? AND category=? AND container_id IS ? AND ready_at IS ?) AND (?=0 OR EXISTS(SELECT 1 FROM provider_health WHERE id=1 AND valid=1 AND incidents_json='[]' AND checked_at IS ? AND checked_at>=?)) AND json_extract((SELECT value FROM settings WHERE id=1),'$.pause')=0 AND (SELECT generation FROM account_context WHERE id=1)=? AND (?=0 OR EXISTS(SELECT 1 FROM account_context WHERE id=1 AND reviewed=1 AND account_id IS ?)) AND NOT EXISTS(SELECT 1 FROM publication_slots s JOIN posts o ON o.id=s.post_id WHERE s.account_id IS ? AND (o.status IN ('publishing','ambiguous') OR s.reserved_at>?)) AND NOT EXISTS(SELECT 1 FROM posts o WHERE o.account_id IS ? AND o.status='published' AND o.published_at>?) THEN 1 ELSE 0 END)",
      ).bind(
        guard,
        p.account_id ?? null,
        cap.day,
        cap.daily,
        linked,
        p.account_id ?? null,
        cap.day,
        cap.linked,
        p.id,
        p.lease_owner,
        revision,
        now,
        p.account_id ?? null,
        p.text,
        p.media_json,
        p.scheduled_at,
        p.campaign_link,
        p.category,
        p.container_id,
        p.ready_at ?? null,
        health ? 1 : 0,
        health?.checked_at ?? null,
        new Date(at.getTime() - 20 * 60000).toISOString(),
        account.generation,
        zeroCost(env) ? 1 : 0,
        p.account_id ?? null,
        p.account_id ?? null,
        new Date(at.getTime() - 45 * 60000).toISOString(),
        p.account_id ?? null,
        new Date(at.getTime() - 45 * 60000).toISOString(),
      ),
      env.DB.prepare("INSERT INTO publication_slots VALUES(?,?,?,?,?)").bind(
        p.id,
        p.account_id ?? null,
        cap.day,
        linked,
        now,
      ),
      env.DB.prepare("UPDATE posts SET status='publishing' WHERE id=?").bind(
        p.id,
      ),
      env.DB.prepare("DELETE FROM operation_guards WHERE id=?").bind(guard),
    ]);
  } catch {
    const latest = await dayCapacity(env, p.account_id ?? null, at);
    if (latest.n >= latest.daily) throw new Fault("daily_limit", 409);
    if (linked && latest.links >= latest.linked)
      throw new Fault("promotional_limit", 409);
    const ambiguous = await one(
      env,
      "SELECT id FROM posts WHERE account_id IS ? AND status='ambiguous' LIMIT 1",
      p.account_id ?? null,
    );
    if (ambiguous) throw new Fault("ambiguous_publication", 409);
    const spacing = await one(
      env,
      "SELECT s.post_id FROM publication_slots s JOIN posts o ON o.id=s.post_id WHERE s.account_id IS ? AND (o.status='publishing' OR s.reserved_at>?) LIMIT 1",
      p.account_id ?? null,
      new Date(at.getTime() - 45 * 60000).toISOString(),
    );
    const recent = await one(
      env,
      "SELECT id FROM posts WHERE account_id IS ? AND status='published' AND published_at>? LIMIT 1",
      p.account_id ?? null,
      new Date(at.getTime() - 45 * 60000).toISOString(),
    );
    if (spacing || recent) throw new Fault("spacing_limit", 409);
    throw new Fault("publish_transition_conflict", 409);
  }
  return cap.day;
}
export async function recoverUncertain(env: Env) {
  const result = await run(
    env,
    "UPDATE posts SET status='ambiguous',last_error='interrupted_publish' WHERE status='publishing' AND (lease_until IS NULL OR lease_until<?)",
    nowISO(),
  );
  const unresolved = await one<{ n: number }>(
    env,
    "SELECT count(*) n FROM posts WHERE status='ambiguous'",
  );
  if (result.meta.changes || unresolved!.n)
    await pauseFor(env, "ambiguous_publication");
}
/** Dashboard notice plus an optional pre-existing free alert receiver; never generates content. */
export async function inventoryHealth(env: Env, force = false) {
  if (!zeroCost(env)) return null;
  const capturedNow = Date.now();
  const at = new Date(capturedNow).toISOString();
  const freshnessCutoff = capturedNow - 3600000;
  const snapshot = await one<any>(
    env,
    `SELECT c.account_id target_account,c.reviewed,s.value settings_value,h.*,
    CASE WHEN c.reviewed=1 AND c.account_id IS NOT NULL AND (?=1 OR h.inventory_checked_at IS NULL OR h.inventory_checked_at<=?)
      THEN (SELECT count(*) FROM posts p WHERE p.account_id=c.account_id AND p.status IN('approved','processing') AND p.scheduled_at>=? AND p.approved_hash IS NOT NULL)
      ELSE NULL END future_count
    FROM account_context c CROSS JOIN settings s LEFT JOIN live_health h ON h.account_id=c.account_id
    WHERE c.id=1 AND s.id=1`,
    force ? 1 : 0,
    new Date(freshnessCutoff).toISOString(),
    at,
  );
  if (!snapshot?.target_account || !snapshot.reviewed) return null;
  const c = { account_id: snapshot.target_account };
  const prev = snapshot.inventory_checked_at
    ? {
        account_id: c.account_id,
        inventory_notice_day: snapshot.inventory_notice_day,
        inventory_low: snapshot.inventory_low,
        inventory_count: snapshot.inventory_count,
        inventory_days: snapshot.inventory_days,
        inventory_checked_at: snapshot.inventory_checked_at,
      }
    : null;
  if (!force && prev && Date.parse(prev.inventory_checked_at) > freshnessCutoff)
    return prev;
  const s = JSON.parse(snapshot.settings_value);
  const row = { n: snapshot.future_count };
  // Count/3 is conservative supply, not a promise that all future slots are contiguous.
  const coverage = row!.n / Math.min(s.dailyVolume, 3),
    low = coverage < 7;
  await run(
    env,
    "INSERT INTO live_health VALUES(?,?,?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET inventory_low=excluded.inventory_low,inventory_count=excluded.inventory_count,inventory_days=excluded.inventory_days,inventory_checked_at=excluded.inventory_checked_at",
    c.account_id,
    prev?.inventory_notice_day ?? null,
    low ? 1 : 0,
    row!.n,
    coverage,
    nowISO(),
  );
  if (low) {
    const day = localDay(new Date());
    if (prev?.inventory_notice_day === day)
      return { approvedFuture: row!.n, coverageDays: coverage, low };
    await run(
      env,
      "UPDATE live_health SET inventory_notice_day=? WHERE account_id=?",
      day,
      c.account_id,
    );
    await event(
      env,
      "alert",
      c.account_id,
      row!.n ? "reviewed_inventory_below_7_days" : "awaiting_reviewed_content",
    );
  }
  return { approvedFuture: row!.n, coverageDays: coverage, low };
}
