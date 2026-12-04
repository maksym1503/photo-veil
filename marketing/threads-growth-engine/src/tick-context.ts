import {
  Env,
  Settings,
  Credential,
  Post,
  Media,
  Fault,
  primeRequestRead,
  uuid,
} from "./types";
import type { AccountContext } from "./accounts";
import type { ProviderHealth } from "./provider-monitor";

export interface PublicationView {
  postId: string;
  observedAt: string;
  leaseOwner: string;
  approvedHash: string | null;
  media: Media[];
  recentPublishedAt: string | null;
  history: string[];
  quota: {
    account_id: string;
    generation: number;
    used: number;
    total: number;
    checked_at: string;
  } | null;
  providerHealth: ProviderHealth | null;
}
export interface TickPreparation {
  owner: string;
  held: boolean;
  paused: boolean;
  ambiguous: boolean;
  pauseChanged: boolean;
  settings: Settings;
  account: AccountContext;
  credential: Credential | null;
  post: Post | null;
  view: PublicationView | null;
}

/** A single transactional request snapshot. All views are advisory; final SQL fences remain authoritative. */
export async function prepareTick(
  env: Env,
  options: { acquire: boolean; claim: boolean; at?: Date },
): Promise<TickPreparation> {
  const at = options.at ?? new Date(),
    now = at.toISOString(),
    owner = uuid();
  const earlier = (ms: number) => new Date(at.getTime() - ms).toISOString();
  const held =
    "EXISTS(SELECT 1 FROM locks WHERE name='tick' AND owner=? AND until_at>?)";
  const unpaused =
    "json_extract((SELECT value FROM settings WHERE id=1),'$.pause')=0";
  const account =
    "SELECT account_id FROM account_context WHERE id=1 AND reviewed=1 AND account_id IS NOT NULL";
  const owned = "SELECT * FROM posts WHERE lease_owner=? AND lease_until>?";
  const finalOwned = `${owned} AND container_id IS NOT NULL AND ready_at>=? AND ready_at<=?`;
  const result = await env.DB.batch([
    env.DB.prepare(
      "UPDATE posts SET status='ambiguous',last_error='interrupted_publish' WHERE status='publishing' AND (lease_until IS NULL OR lease_until<?)",
    ).bind(now),
    env.DB.prepare(
      "UPDATE settings SET value=json_set(value,'$.pause',json('true'),'$.pauseReason','ambiguous_publication') WHERE id=1 AND EXISTS(SELECT 1 FROM posts WHERE status='ambiguous') AND (json_extract(value,'$.pause') IS NOT 1 OR json_extract(value,'$.pauseReason') IS NOT 'ambiguous_publication') RETURNING value",
    ),
    env.DB.prepare(
      "INSERT INTO events(id,at,kind,entity_id,code) SELECT ?,?,'alert',NULL,'ambiguous_publication' WHERE changes()>0",
    ).bind(uuid(), now),
    env.DB.prepare(
      `INSERT INTO locks(name,owner,until_at) SELECT 'tick',?,? WHERE ?=1 AND ${unpaused} ON CONFLICT(name) DO UPDATE SET owner=excluded.owner,until_at=excluded.until_at WHERE locks.until_at<? RETURNING owner`,
    ).bind(
      owner,
      new Date(at.getTime() + 55000).toISOString(),
      options.acquire ? 1 : 0,
      now,
    ),
    env.DB.prepare(
      `UPDATE posts SET status='missed',last_error='schedule_expired' WHERE status IN ('approved','processing') AND scheduled_at<? AND (lease_until IS NULL OR lease_until<?) AND account_id IN (${account}) AND ${held} AND ${unpaused}`,
    ).bind(earlier(2 * 3600000), now, owner, now),
    env.DB.prepare(
      `UPDATE posts SET lease_owner=?,lease_until=? WHERE id=(SELECT id FROM posts WHERE status IN ('approved','processing') AND scheduled_at<=? AND next_attempt_at<=? AND (lease_until IS NULL OR lease_until<?) AND account_id IN (${account}) ORDER BY scheduled_at,id LIMIT 1) AND ?=1 AND ${held} AND ${unpaused} RETURNING *`,
    ).bind(
      owner,
      new Date(at.getTime() + 120000).toISOString(),
      now,
      now,
      now,
      options.claim ? 1 : 0,
      owner,
      now,
    ),
    env.DB.prepare(
      "SELECT value,EXISTS(SELECT 1 FROM posts WHERE status='ambiguous') ambiguous FROM settings WHERE id=1",
    ),
    env.DB.prepare("SELECT * FROM account_context WHERE id=1"),
    env.DB.prepare("SELECT * FROM credentials WHERE id=1"),
    env.DB.prepare(
      `SELECT m.* FROM (${owned}) p JOIN json_each(p.media_json) j JOIN media m ON m.key=json_extract(j.value,'$.key') AND m.sha256=json_extract(j.value,'$.sha256') AND m.approved=1 ORDER BY CAST(j.key AS INTEGER)`,
    ).bind(owner, now),
    env.DB.prepare(
      `SELECT o.published_at FROM posts o JOIN (${owned}) p ON o.account_id IS p.account_id WHERE o.status='published' AND o.published_at>? ORDER BY o.published_at DESC LIMIT 1`,
    ).bind(owner, now, earlier(45 * 60000)),
    env.DB.prepare(
      `SELECT h.text FROM posts h JOIN (${finalOwned}) p ON h.account_id IS p.account_id WHERE h.id!=p.id AND h.status NOT IN ('cancelled','failed') ORDER BY h.scheduled_at DESC LIMIT 100`,
    ).bind(owner, now, earlier(10 * 60000), now),
    env.DB.prepare(
      `SELECT q.* FROM meta_quota q JOIN account_context a ON a.id=1 AND a.account_id=q.account_id AND a.generation=q.generation WHERE EXISTS(${owned})`,
    ).bind(owner, now),
    env.DB.prepare(
      `SELECT h.* FROM provider_health h WHERE h.id=1 AND EXISTS(${finalOwned})`,
    ).bind(owner, now, earlier(10 * 60000), now),
  ]);
  const first = <T>(index: number) =>
    (result[index].results[0] as T | undefined) ?? null;
  const row = first<{ value: string; ambiguous: number }>(6),
    context = first<AccountContext>(7);
  if (!row) throw new Fault("settings_schema_missing", 503);
  if (!context) throw new Fault("account_schema_missing", 503);
  const settings = JSON.parse(row.value) as Settings,
    credential = first<Credential>(8),
    post = first<Post>(5);
  primeRequestRead(env, "settings", settings);
  primeRequestRead(env, "account", context);
  primeRequestRead(env, "credentials", credential);
  return {
    owner,
    held: first<{ owner: string }>(3)?.owner === owner,
    paused: settings.pause,
    ambiguous: !!row.ambiguous,
    pauseChanged: result[1].results.length > 0,
    settings,
    account: context,
    credential,
    post,
    view: post
      ? {
          postId: post.id,
          observedAt: now,
          leaseOwner: owner,
          approvedHash: post.approved_hash,
          media: result[9].results.map((m) => ({
            ...(m as Record<string, unknown>),
            approved: true,
          })) as unknown as Media[],
          recentPublishedAt:
            first<{ published_at: string }>(10)?.published_at ?? null,
          history: (result[11].results as unknown as { text: string }[]).map(
            (h) => h.text,
          ),
          quota: first<NonNullable<PublicationView["quota"]>>(12),
          providerHealth: first<ProviderHealth>(13),
        }
      : null,
  };
}
