import { Env, Fault, one, settings, nowISO, event, uuid } from "./types";
import { activeAccount, zeroCost } from "./accounts";
export async function armLive(env: Env, input: any) {
  if (
    !zeroCost(env) ||
    env.MODE !== "REVIEW" ||
    !env.OWNER_LIVE_APPROVAL ||
    input.authorization_reference !== env.OWNER_LIVE_APPROVAL
  )
    throw new Fault("live_arming_not_authorized", 409);
  const s = await settings(env),
    account = await activeAccount(env);
  if (
    !s.pause ||
    !account.reviewed ||
    !account.account_id ||
    account.account_id !== env.EXPECTED_THREADS_USER_ID
  )
    throw new Fault("pause_and_review_identity_before_arming", 409);
  const existing = await one<any>(
    env,
    "SELECT * FROM live_activation WHERE account_id=?",
    account.account_id,
  );
  if (existing)
    return { first_live_at: existing.first_live_at, already_armed: true };
  const health = await one<any>(
    env,
    "SELECT * FROM provider_health WHERE id=1",
  );
  if (
    !health?.valid ||
    !health.checked_at ||
    !Number.isFinite(Date.parse(health.checked_at)) ||
    Date.parse(health.checked_at) > Date.now() ||
    Date.parse(health.checked_at) < Date.now() - 20 * 60000 ||
    JSON.parse(health.incidents_json).some(
      (c: string) => c !== "provider_cpu_limit",
    )
  )
    throw new Fault("verify_staging_provider_before_arming", 409);
  const at = nowISO(),
    guard = uuid();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO operation_guards VALUES(?,CASE WHEN NOT EXISTS(SELECT 1 FROM live_activation WHERE account_id=?) AND (SELECT generation FROM account_context WHERE id=1)=? AND (SELECT account_id FROM account_context WHERE id=1)=? AND json_extract((SELECT value FROM settings WHERE id=1),'$.pause')=1 AND (SELECT checked_at FROM provider_health WHERE id=1) IS ? AND (SELECT valid FROM provider_health WHERE id=1)=1 AND (SELECT incidents_json FROM provider_health WHERE id=1)=? AND (SELECT attempted_at FROM provider_health WHERE id=1) IS ? AND ((SELECT lease_until FROM provider_health WHERE id=1) IS NULL OR (SELECT lease_until FROM provider_health WHERE id=1)<?) THEN 1 ELSE 0 END)",
    ).bind(
      guard,
      account.account_id,
      account.generation,
      account.account_id,
      health.checked_at,
      health.incidents_json,
      health.attempted_at,
      at,
    ),
    env.DB.prepare("INSERT INTO live_activation VALUES(?,?,?,?,?)").bind(
      account.account_id,
      at,
      env.OWNER_LIVE_APPROVAL,
      account.generation,
      JSON.stringify(health),
    ),
    env.DB.prepare(
      "UPDATE provider_health SET attempted_at=NULL,checked_at=NULL,window_start=?,window_end=NULL,valid=0,observation_state='unavailable',sample_count=0,observed_requests=NULL,max_p99_ms=NULL,errors=NULL,last_sample_at=NULL,last_observed_p99_ms=NULL,statuses_json='{}',event_types_json='{}',incidents_json='[]',diagnostics_json='[\"initial_live_epoch_armed\"]',lease_owner=NULL,lease_until=NULL WHERE id=1",
    ).bind(at),
    env.DB.prepare("DELETE FROM operation_guards WHERE id=?").bind(guard),
  ]);
  await event(
    env,
    "live_activation",
    account.account_id,
    "first_epoch_armed_staging_evidence_retained",
  );
  return { first_live_at: at, already_armed: false };
}
