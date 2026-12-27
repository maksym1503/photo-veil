import { activeAccount, zeroCost } from "../accounts";
import { Env, Fault, one, nowISO, uuid } from "../types";

type Permission = "off" | "review" | "auto";
export interface Config {
  level: number;
  content: boolean;
  visuals: boolean;
  publishing: boolean;
  experiments: boolean;
  strategy: boolean;
  discovery: boolean;
  own: Permission;
  external: Permission;
  dailyLimit: number;
  budgetMicros: 0;
}
export const defaults: Config = {
  level: 1,
  content: false,
  visuals: false,
  publishing: false,
  experiments: false,
  strategy: false,
  discovery: false,
  own: "off",
  external: "off",
  dailyLimit: 2,
  budgetMicros: 0,
};
export function validateConfig(c: Config) {
  if (
    !c ||
    Object.keys(c).length !== Object.keys(defaults).length ||
    Object.keys(defaults).some(
      (k) =>
        !Object.hasOwn(c, k) ||
        typeof c[k as keyof Config] !== typeof defaults[k as keyof Config],
    ) ||
    ![1, 2, 3].includes(c.level) ||
    !Number.isInteger(c.dailyLimit) ||
    c.dailyLimit < 0 ||
    c.dailyLimit > 5 ||
    ![c.own, c.external].every((v) => ["off", "review", "auto"].includes(v)) ||
    c.budgetMicros !== 0
  )
    throw new Fault("invalid_lab_controls_or_nonzero_spend", 400);
  return c;
}
export async function context(env: Env) {
  const c = await activeAccount(env);
  if (
    !zeroCost(env) ||
    !c.reviewed ||
    !c.account_id ||
    (env.EXPECTED_THREADS_USER_ID &&
      env.EXPECTED_THREADS_USER_ID !== c.account_id)
  )
    throw new Fault("lab_needs_reviewed_account_and_zero_cost", 409);
  const scope = c.account_id + "/" + c.generation;
  const row = await one<{ version: number; config: string }>(
    env,
    "SELECT version,config FROM lab_config WHERE scope=?",
    scope,
  );
  const verified = await one<{ grants: string }>(
    env,
    "SELECT g.grants FROM lab_read_grants g JOIN credentials c ON c.id=1 AND c.user_id=? AND c.issued_at=g.credential_at WHERE g.scope=? AND c.expires_at>? AND g.verified_at>?",
    c.account_id,
    scope,
    nowISO(),
    new Date(Date.now() - 86400000).toISOString(),
  );
  return {
    reads: verified ? (JSON.parse(verified.grants) as string[]) : [],
    env,
    scope,
    account: c.account_id,
    generation: c.generation,
    version: row?.version ?? 0,
    config: row ? validateConfig(JSON.parse(row.config)) : defaults,
  };
}
export type Lab = Awaited<ReturnType<typeof context>>;
// Only this account generation may delegate queue admission. Existing
// publisher checks (including emergency pause) still govern every dispatch.
export function delegated(l: Lab) {
  const { env, config } = l;
  return (
    env.LAB_POST_AUTHORITY === l.scope &&
    env.EXPECTED_THREADS_USER_ID === l.account &&
    env.MODE === "LIVE" &&
    env.ZERO_COST === "true" &&
    env.LIVE_PUBLISHING === "true" &&
    !!env.OWNER_LIVE_APPROVAL &&
    !!env.PUBLIC_ORIGIN?.startsWith("https://") &&
    config.level === 3 &&
    config.content &&
    config.publishing &&
    config.budgetMicros === 0
  );
}
export function record(
  l: Lab,
  action: string,
  reason: string,
  evidence: string,
  expected: string,
  actual: string | null = null,
) {
  return l.env.DB.prepare(
    "INSERT INTO lab_activity VALUES(?,?,?,?,?,?,?,?)",
  ).bind(uuid(), l.scope, nowISO(), action, reason, evidence, expected, actual);
}
// Use the existing CHECK constraint to roll back *every* statement on a stale read.
export async function commit(
  l: Lab,
  statements: D1PreparedStatement[],
  extra = "1",
  params: unknown[] = [],
) {
  const db = l.env.DB,
    guard = uuid();
  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO operation_guards SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM account_context WHERE id=1 AND reviewed=1 AND account_id=? AND generation=?) AND COALESCE((SELECT version FROM lab_config WHERE scope=?),0)=? AND (${extra}) THEN 1 ELSE 0 END`,
        )
        .bind(guard, l.account, l.generation, l.scope, l.version, ...params),
      ...statements,
      db.prepare("DELETE FROM operation_guards WHERE id=?").bind(guard),
    ]);
  } catch (e) {
    if (/constraint|unique|operation_guards/i.test(String(e)))
      throw new Fault("lab_conflict_refresh", 409);
    throw e;
  }
}
export const unpaused =
  "json_extract((SELECT value FROM settings WHERE id=1),'$.pause')=0";
