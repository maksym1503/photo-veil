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

// Repository-owned column names only; never interpolate caller input into SQL.
function objectSQL(alias: string, columns: string) {
  return (
    "json_object(" +
    columns
      .split(" ")
      .map((k) => `'${k}',${alias}.${k}`)
      .join(",") +
    ")"
  );
}
const PROVIDER_STRINGS =
  "observation_state statuses_json event_types_json incidents_json diagnostics_json";
const PROVIDER_NULL_STRINGS =
  "attempted_at checked_at window_start window_end account_day last_sample_at lease_owner lease_until";
const PROVIDER_NUMBERS = "id valid sample_count";
const PROVIDER_NULL_NUMBERS =
  "observed_requests max_p99_ms errors last_observed_p99_ms workers_requests d1_rows_read d1_rows_written storage_bytes max_database_bytes storage_databases";
const PROVIDER_COLUMNS = [
  PROVIDER_STRINGS,
  PROVIDER_NULL_STRINGS,
  PROVIDER_NUMBERS,
  PROVIDER_NULL_NUMBERS,
].join(" ");
function record(value: any): value is Record<string, any> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function nullableString(value: unknown) {
  return value === null || typeof value === "string";
}
function fields(value: any, numbers: string, strings: string) {
  return (
    record(value) &&
    (!numbers ||
      numbers
        .split(" ")
        .every(
          (k) => typeof value[k] === "number" && Number.isFinite(value[k]),
        )) &&
    (!strings || strings.split(" ").every((k) => typeof value[k] === "string"))
  );
}
function validProvider(value: any): value is ProviderHealth {
  return (
    fields(value, PROVIDER_NUMBERS, PROVIDER_STRINGS) &&
    PROVIDER_NULL_STRINGS.split(" ").every((k) => nullableString(value[k])) &&
    PROVIDER_NULL_NUMBERS.split(" ").every(
      (k) =>
        value[k] === null ||
        (typeof value[k] === "number" && Number.isFinite(value[k])),
    )
  );
}
function decodeJSON(value: unknown, nullable = false): any {
  if (nullable && value === null) return null;
  if (typeof value !== "string")
    throw new Fault("tick_snapshot_malformed", 503);
  try {
    return JSON.parse(value);
  } catch {
    throw new Fault("tick_snapshot_malformed", 503);
  }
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
      `SELECT
      (SELECT value FROM settings WHERE id=1) settings_value,
      EXISTS(SELECT 1 FROM posts WHERE status='ambiguous') ambiguous,
      (SELECT ${objectSQL("a", "id account_id generation reviewed")} FROM account_context a WHERE id=1) account_json,
      (SELECT ${objectSQL("c", "user_id username token_cipher issued_at expires_at")} FROM credentials c WHERE id=1) credential_json,
      (SELECT json_group_array(${objectSQL("m", "key sha256 mime bytes width height alt approved")}) FROM (
        SELECT m.* FROM (${owned}) p JOIN json_each(p.media_json) j JOIN media m
          ON m.key=json_extract(j.value,'$.key') AND m.sha256=json_extract(j.value,'$.sha256') AND m.approved=1
          ORDER BY CAST(j.key AS INTEGER)) m) media_json,
      (SELECT o.published_at FROM posts o JOIN (${owned}) p ON o.account_id IS p.account_id
        WHERE o.status='published' AND o.published_at>? ORDER BY o.published_at DESC LIMIT 1) recent_published_at,
      (SELECT json_group_array(text) FROM (SELECT h.text FROM posts h JOIN (${finalOwned}) p ON h.account_id IS p.account_id
        WHERE h.id!=p.id AND h.status NOT IN ('cancelled','failed') ORDER BY h.scheduled_at DESC LIMIT 100)) history_json,
      (SELECT ${objectSQL("q", "account_id generation used total checked_at")} FROM meta_quota q
        JOIN account_context a ON a.id=1 AND a.account_id=q.account_id AND a.generation=q.generation WHERE EXISTS(${owned})) quota_json,
      (SELECT ${objectSQL("h", PROVIDER_COLUMNS)} FROM provider_health h WHERE h.id=1 AND EXISTS(${finalOwned})) provider_json
    `,
    ).bind(
      owner,
      now,
      owner,
      now,
      earlier(45 * 60000),
      owner,
      now,
      earlier(10 * 60000),
      now,
      owner,
      now,
      owner,
      now,
      earlier(10 * 60000),
      now,
    ),
  ]);
  const first = <T>(index: number) =>
    (result[index].results[0] as T | undefined) ?? null;
  const row = first<Record<string, unknown>>(6);
  if (!row || row.settings_value === null)
    throw new Fault("settings_schema_missing", 503);
  if (row.account_json === null) throw new Fault("account_schema_missing", 503);
  // Decode the entire advisory snapshot before priming any request cache. A malformed
  // array must never silently become empty publication history or an absent guard.
  const settings = decodeJSON(row.settings_value),
    context = decodeJSON(row.account_json),
    credential = decodeJSON(row.credential_json, true),
    media = decodeJSON(row.media_json),
    history = decodeJSON(row.history_json),
    quota = decodeJSON(row.quota_json, true),
    provider = decodeJSON(row.provider_json, true);
  if (
    !record(settings) ||
    typeof settings.pause !== "boolean" ||
    !fields(context, "id generation reviewed", "") ||
    context.id !== 1 ||
    ![0, 1].includes(context.reviewed) ||
    !nullableString(context.account_id) ||
    (credential !== null &&
      (!fields(credential, "", "user_id token_cipher issued_at expires_at") ||
        !nullableString(credential.username))) ||
    !Array.isArray(media) ||
    !media.every(
      (m) =>
        fields(m, "bytes width height approved", "key sha256 mime alt") &&
        m.approved === 1,
    ) ||
    !Array.isArray(history) ||
    history.length > 100 ||
    !history.every((t) => typeof t === "string") ||
    !nullableString(row.recent_published_at) ||
    ![0, 1].includes(row.ambiguous as number) ||
    (quota !== null &&
      !fields(quota, "generation used total", "account_id checked_at")) ||
    (provider !== null && !validProvider(provider))
  )
    throw new Fault("tick_snapshot_malformed", 503);
  const post = first<Post>(5);
  primeRequestRead(env, "settings", settings);
  primeRequestRead(env, "account", context);
  primeRequestRead(env, "credentials", credential);

  return {
    owner,
    held: first<{ owner: string }>(3)?.owner === owner,
    paused: settings.pause,
    ambiguous: !!row.ambiguous,
    pauseChanged: result[1].results.length > 0,
    settings: settings as unknown as Settings,
    account: context as unknown as AccountContext,
    credential: credential as unknown as Credential | null,
    post,
    view: post
      ? {
          postId: post.id,
          observedAt: now,
          leaseOwner: owner,
          approvedHash: post.approved_hash,
          media: media.map((m) => ({ ...m, approved: true })) as Media[],
          recentPublishedAt: row.recent_published_at as string | null,
          history,
          quota: quota as PublicationView["quota"],
          providerHealth: provider as ProviderHealth | null,
        }
      : null,
  };
}
