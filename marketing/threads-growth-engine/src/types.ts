export interface Env {
  DB: D1Database;
  MEDIA?: R2Bucket;
  ZERO_COST?: string;
  CF_ANALYTICS_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  CF_WORKER_NAME?: string;
  CF_MONITOR_START?: string;
  LIVE_CANARY_POST_ID?: string;
  LIVE_CANARY_ACCEPTED?: string;
  MEDIA_BACKEND?: string;
  ASSETS: Fetcher;
  ADMIN_TOKEN?: string;
  TOKEN_ENCRYPTION_KEY?: string;
  THREADS_APP_ID?: string;
  THREADS_APP_SECRET?: string;
  OAUTH_REDIRECT_URI?: string;
  EXPECTED_THREADS_USER_ID?: string;
  OPENAI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  LLM_PROVIDER?: string;
  LLM_MODEL?: string;
  AI_ENABLED?: string;
  AI_REQUEST_RESERVE_MICROS?: string;
  AI_INPUT_MICROS_PER_MILLION?: string;
  AI_OUTPUT_MICROS_PER_MILLION?: string;
  MODE?: string;
  LIVE_PUBLISHING?: string;
  OWNER_LIVE_APPROVAL?: string;
  PUBLIC_ORIGIN?: string;
  AUTO_APPROVAL_POLICY_JSON?: string;
  OWNER_AUTONOMOUS_APPROVAL?: string;
  APPLE_CAMPAIGN_URL?: string;
  ALERT_WEBHOOK_URL?: string;
}
export interface Settings {
  dailyVolume: number;
  timezone: string;
  pause: boolean;
  monthlyBudgetMicros: number;
  autoGenerate: boolean;
  autoApprove: false;
  model: string;
  mix: Record<string, number>;
  linkTarget: number;
}
export interface Media {
  key: string;
  sha256: string;
  alt: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
  approved: boolean;
}
export interface Post {
  id: string;
  account_id?: string | null;
  original_text?: string | null;
  source_json?: string;
  strategy_version?: string;
  text: string;
  category: string;
  topic: string;
  hook: string;
  hook_type: string;
  style: string;
  audience: string;
  scheduled_at: string;
  campaign_link: string | null;
  media_json: string;
  model: string;
  quality_json: string;
  content_hash: string;
  approved_hash: string | null;
  status: string;
  container_id: string | null;
  ready_at?: string | null;
  children_json: string;
  remote_id: string | null;
  permalink: string | null;
  published_at: string | null;
  attempts: number;
  polls: number;
  next_attempt_at: string;
  lease_owner: string | null;
  lease_until: string | null;
  last_error: string | null;
}
export interface Credential {
  user_id: string;
  username: string;
  token_cipher: string;
  issued_at: string;
  expires_at: string;
}
export const CATEGORIES = [
  "everyday",
  "humor",
  "story",
  "product",
  "question",
] as const;
export const APP_STORE =
  "https://apps.apple.com/us/app/blur-watermark-metadata/id6822230720";
export const nowISO = () => new Date().toISOString();
export const uuid = () => crypto.randomUUID();
export async function rows<T>(
  env: Env,
  sql: string,
  ...args: unknown[]
): Promise<T[]> {
  return (
    await env.DB.prepare(sql)
      .bind(...args)
      .all<T>()
  ).results;
}
export async function one<T>(
  env: Env,
  sql: string,
  ...args: unknown[]
): Promise<T | null> {
  return env.DB.prepare(sql)
    .bind(...args)
    .first<T>();
}
export async function run(env: Env, sql: string, ...args: unknown[]) {
  return env.DB.prepare(sql)
    .bind(...args)
    .run();
}
export async function settings(env: Env): Promise<Settings> {
  const r = await one<{ value: string }>(
    env,
    "SELECT value FROM settings WHERE id=1",
  );
  if (!r) throw new Error("schema_missing");
  return JSON.parse(r.value);
}
export async function event(
  env: Env,
  kind: string,
  entity: string | null,
  code: string,
) {
  await run(
    env,
    "INSERT INTO events VALUES(?,?,?,?,?)",
    uuid(),
    nowISO(),
    kind,
    entity,
    code.slice(0, 100),
  );
  console.log(JSON.stringify({ kind, entity, code: code.slice(0, 100) }));
  if (kind === "alert" && env.ALERT_WEBHOOK_URL?.startsWith("https://"))
    await fetch(env.ALERT_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service: "vail-growth",
        kind,
        entity,
        code: code.slice(0, 100),
        at: nowISO(),
      }),
      signal: AbortSignal.timeout(5000),
    }).catch(() => {});
}
export class Fault extends Error {
  constructor(
    public code: string,
    public status = 400,
  ) {
    super(code);
  }
}
export const assert = (
  condition: unknown,
  code: string,
  status = 400,
): asserts condition => {
  if (!condition) throw new Fault(code, status);
};
