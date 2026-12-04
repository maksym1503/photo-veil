import {
  Env,
  Post,
  Fault,
  one,
  rows,
  run,
  nowISO,
  event,
  requestRead,
} from "./types";
import { slots, nextDay, localDay } from "./schedule";
export interface AccountContext {
  id: number;
  account_id: string | null;
  generation: number;
  reviewed: number;
}
export const zeroCost = (env: Env) => env.ZERO_COST !== "false";
export async function activeAccount(env: Env): Promise<AccountContext> {
  const context = await requestRead(env, "account", () =>
    one<AccountContext>(env, "SELECT * FROM account_context WHERE id=1"),
  );
  if (!context) throw new Fault("account_schema_missing", 503);
  return context;
}
export async function assertPostAccount(env: Env, p: Post, apiUser?: string) {
  if (!zeroCost(env)) return;
  const c = await activeAccount(env);
  if (
    !c.reviewed ||
    !c.account_id ||
    p.account_id !== c.account_id ||
    (apiUser && apiUser !== c.account_id)
  )
    throw new Fault("post_account_mismatch", 409);
}
export async function switchAccount(env: Env, input: any) {
  const c = await activeAccount(env);
  if (
    input.expected_generation !== c.generation ||
    !(
      input.account_id === null ||
      (typeof input.account_id === "string" &&
        /^[A-Za-z0-9_-]{1,80}$/.test(input.account_id))
    )
  )
    throw new Fault("account_switch_conflict", 409);
  const busy = await one(
    env,
    "SELECT id FROM posts WHERE status IN ('publishing','ambiguous') OR lease_until>? LIMIT 1",
    nowISO(),
  );
  if (busy) throw new Fault("resolve_inflight_publication_before_switch", 409);
  const guard = crypto.randomUUID();
  await guardedBatch(env, [
    env.DB.prepare(
      "INSERT INTO operation_guards VALUES(?,CASE WHEN (SELECT generation FROM account_context WHERE id=1)=? AND NOT EXISTS(SELECT 1 FROM posts WHERE status IN ('publishing','ambiguous') OR lease_until>?) THEN 1 ELSE 0 END)",
    ).bind(guard, c.generation, nowISO()),
    env.DB.prepare(
      "UPDATE settings SET value=json_set(value,'$.pause',json('true')) WHERE id=1",
    ),
    env.DB.prepare(
      "UPDATE account_context SET account_id=?,generation=generation+1,reviewed=0 WHERE id=1 AND generation=?",
    ).bind(input.account_id, c.generation),
    env.DB.prepare("DELETE FROM credentials"),
    env.DB.prepare("DELETE FROM pending_connections"),
    env.DB.prepare("DELETE FROM oauth_states"),
    env.DB.prepare(
      "UPDATE posts SET status='draft',approved_hash=NULL,container_id=NULL,children_json='[]' WHERE account_id IS ? AND status IN ('approved','processing') AND (lease_until IS NULL OR lease_until<?)",
    ).bind(c.account_id, nowISO()),
    env.DB.prepare("DELETE FROM operation_guards WHERE id=?").bind(guard),
  ]);
  await event(env, "account_switch", null, "paused_review_required");
  return activeAccount(env);
}
export async function confirmAccount(env: Env, input: any) {
  const c = await activeAccount(env);
  const pending = await one<any>(
    env,
    "SELECT * FROM pending_connections WHERE id=1",
  );
  if (
    !pending ||
    input.generation !== c.generation ||
    pending.generation !== c.generation ||
    input.account_id !== pending.account_id ||
    pending.expires_at <= nowISO() ||
    (c.account_id && c.account_id !== pending.account_id)
  )
    throw new Fault("pending_identity_conflict", 409);
  const guard = crypto.randomUUID();
  await guardedBatch(env, [
    env.DB.prepare(
      "INSERT INTO operation_guards VALUES(?,CASE WHEN (SELECT generation FROM account_context WHERE id=1)=? AND EXISTS(SELECT 1 FROM pending_connections WHERE id=1 AND account_id=? AND token_cipher=? AND generation=? AND expires_at>?) THEN 1 ELSE 0 END)",
    ).bind(
      guard,
      c.generation,
      pending.account_id,
      pending.token_cipher,
      c.generation,
      nowISO(),
    ),
    env.DB.prepare(
      "UPDATE settings SET value=json_set(value,'$.pause',json('true')) WHERE id=1",
    ),
    env.DB.prepare("INSERT OR REPLACE INTO accounts VALUES(?,?,?)").bind(
      pending.account_id,
      pending.username,
      nowISO(),
    ),
    env.DB.prepare(
      "INSERT OR REPLACE INTO credentials(id,user_id,username,token_cipher,issued_at,expires_at) SELECT 1,account_id,username,token_cipher,issued_at,expires_at FROM pending_connections WHERE id=1 AND generation=(SELECT generation FROM account_context WHERE id=1)",
    ),
    env.DB.prepare(
      "UPDATE account_context SET account_id=?,reviewed=1 WHERE id=1 AND generation=?",
    ).bind(pending.account_id, c.generation),
    env.DB.prepare("DELETE FROM pending_connections"),
    env.DB.prepare("DELETE FROM operation_guards WHERE id=?").bind(guard),
  ]);
  return activeAccount(env);
}
export async function launchPlan(env: Env, input: any, apply = false) {
  const c = await activeAccount(env);
  const volume = input.daily_volume ?? 3;
  if (
    ![3, 5].includes(volume) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(input.launch_date) ||
    input.launch_date < localDay(new Date())
  )
    throw new Fault("invalid_launch_date_or_volume");
  const pool = await rows<Post>(
    env,
    "SELECT * FROM posts WHERE status IN ('draft','missed') AND (account_id IS NULL OR account_id IS ?) AND remote_id IS NULL AND container_id IS NULL ORDER BY scheduled_at,id LIMIT 98",
    c.account_id,
  );
  const plan: { id: string; scheduled_at: string }[] = [];
  const remaining = [...pool];
  let dayIndex = 0;
  while (remaining.length) {
    const day = nextDay(input.launch_date, dayIndex);
    const times = slots(day, volume, () => ((dayIndex * 37 + 17) % 101) / 101);
    let links = 0;
    for (let slot = 0; slot < volume; slot++) {
      const index = remaining.findIndex((p) => !p.campaign_link || links < 1);
      if (index < 0) break;
      const p = remaining.splice(index, 1)[0];
      if (p.campaign_link) links++;
      plan.push({ id: p.id, scheduled_at: times[slot] });
    }
    dayIndex++;
  }
  if (plan.some((p) => Date.parse(p.scheduled_at) <= Date.now() + 10 * 60000))
    throw new Fault("launch_slots_must_be_future");
  if (!apply)
    return {
      account_id: c.account_id,
      generation: c.generation,
      daily_volume: volume,
      plan,
    };
  if (
    !c.reviewed ||
    !c.account_id ||
    input.expected_generation !== c.generation
  )
    throw new Fault("review_account_before_launch", 409);
  const snapshot = JSON.stringify(
    pool.map((p) => ({
      id: p.id,
      text: p.text,
      media: p.media_json,
      schedule: p.scheduled_at,
    })),
  );
  const guard = crypto.randomUUID();
  await guardedBatch(env, [
    env.DB.prepare(
      "INSERT INTO operation_guards VALUES(?,CASE WHEN (SELECT generation FROM account_context WHERE id=1)=? AND (SELECT account_id FROM account_context WHERE id=1) IS ? AND (SELECT count(*) FROM posts p JOIN json_each(?) j ON p.id=json_extract(j.value,'$.id') WHERE p.text=json_extract(j.value,'$.text') AND p.media_json=json_extract(j.value,'$.media') AND p.scheduled_at=json_extract(j.value,'$.schedule') AND p.status IN ('draft','missed') AND p.remote_id IS NULL AND p.container_id IS NULL AND (p.account_id IS NULL OR p.account_id IS ?))=? THEN 1 ELSE 0 END)",
    ).bind(
      guard,
      c.generation,
      c.account_id,
      snapshot,
      c.account_id,
      pool.length,
    ),
    env.DB.prepare(
      "UPDATE posts SET account_id=?,scheduled_at=(SELECT json_extract(value,'$.scheduled_at') FROM json_each(?) WHERE json_extract(value,'$.id')=posts.id),status='draft',approved_hash=NULL,lease_owner=NULL,lease_until=NULL,quality_json=json_set(quality_json,'$.approval',json('null')) WHERE id IN (SELECT json_extract(value,'$.id') FROM json_each(?)) AND status IN ('draft','missed') AND remote_id IS NULL AND container_id IS NULL AND (account_id IS NULL OR account_id IS ?)",
    ).bind(
      c.account_id,
      JSON.stringify(plan),
      JSON.stringify(plan),
      c.account_id,
    ),
    env.DB.prepare(
      "UPDATE settings SET value=json_set(value,'$.dailyVolume',?,'$.linkTarget',1,'$.pause',json('true')) WHERE id=1",
    ).bind(volume),
    env.DB.prepare("DELETE FROM operation_guards WHERE id=?").bind(guard),
  ]);
  await event(env, "launch_schedule", c.account_id, "rescheduled_unapproved");
  return { rescheduled: plan.length, account_id: c.account_id, plan };
}

export async function disconnectAccount(env: Env) {
  await guardedBatch(env, [
    env.DB.prepare(
      "UPDATE settings SET value=json_set(value,'$.pause',json('true')) WHERE id=1",
    ),
    env.DB.prepare(
      "UPDATE account_context SET generation=generation+1,reviewed=0 WHERE id=1",
    ),
    env.DB.prepare("DELETE FROM credentials"),
    env.DB.prepare("DELETE FROM pending_connections"),
    env.DB.prepare("DELETE FROM oauth_states"),
  ]);
  return { disconnected: true, paused: true };
}

async function guardedBatch(env: Env, statements: D1PreparedStatement[]) {
  try {
    return await env.DB.batch(statements);
  } catch (e) {
    if (/CHECK constraint|operation_guards/.test(String(e)))
      throw new Fault("account_transition_conflict", 409);
    throw e;
  }
}
