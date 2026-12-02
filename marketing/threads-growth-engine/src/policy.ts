import { zeroCost } from "./accounts";
import {
  Env,
  Post,
  CATEGORIES,
  Fault,
  one,
  run,
  settings,
  nowISO,
} from "./types";
import { hash, revisionHash } from "./security";
import { quality } from "./content";
import { localDay } from "./schedule";
export interface Policy {
  version: 1;
  approvalReference: string;
  categories: string[];
  allowLinks: boolean;
  allowMedia: boolean;
  maxDaily: number;
  minScore: 100;
}
export async function activePolicy(
  env: Env,
): Promise<{ policy: Policy; hash: string } | null> {
  if (zeroCost(env)) return null;
  if (
    env.MODE !== "LIVE" ||
    env.LIVE_PUBLISHING !== "true" ||
    !env.OWNER_LIVE_APPROVAL ||
    !env.OWNER_AUTONOMOUS_APPROVAL ||
    !env.EXPECTED_THREADS_USER_ID ||
    !env.PUBLIC_ORIGIN?.startsWith("https://")
  )
    return null;
  let p: any;
  try {
    p = JSON.parse(env.AUTO_APPROVAL_POLICY_JSON || "");
  } catch {
    return null;
  }
  const fields = [
    "version",
    "approvalReference",
    "categories",
    "allowLinks",
    "allowMedia",
    "maxDaily",
    "minScore",
  ];
  if (
    !p ||
    Array.isArray(p) ||
    Object.keys(p).some((k) => !fields.includes(k)) ||
    p.version !== 1 ||
    typeof p.approvalReference !== "string" ||
    p.approvalReference.length > 160 ||
    p.approvalReference !== env.OWNER_AUTONOMOUS_APPROVAL ||
    !Array.isArray(p.categories) ||
    !p.categories.length ||
    p.categories.length > 5 ||
    new Set(p.categories).size !== p.categories.length ||
    !p.categories.every((c: any) => CATEGORIES.includes(c)) ||
    typeof p.allowLinks !== "boolean" ||
    typeof p.allowMedia !== "boolean" ||
    !Number.isInteger(p.maxDaily) ||
    p.maxDaily < 1 ||
    p.maxDaily > 10 ||
    p.minScore !== 100
  )
    return null;
  const policy: Policy = {
    version: 1,
    approvalReference: p.approvalReference,
    categories: [...p.categories].sort(),
    allowLinks: p.allowLinks,
    allowMedia: p.allowMedia,
    maxDaily: p.maxDaily,
    minScore: 100,
  };
  return { policy, hash: await hash(JSON.stringify(policy)) };
}
export function eligible(p: Post, policy: Policy) {
  const q = quality(p.text, [], p.category);
  const provenance = JSON.parse(p.quality_json);
  return (
    provenance.version === "rules-v1" &&
    provenance.candidatesEvaluated >= 2 &&
    provenance.candidatesEvaluated <= 3 &&
    policy.categories.includes(p.category) &&
    q.pass &&
    q.score >= policy.minScore &&
    (policy.allowLinks || (!p.campaign_link && !/https?:\/\//i.test(p.text))) &&
    (policy.allowMedia || JSON.parse(p.media_json).length === 0) &&
    p.model !== "editorial-v1" &&
    p.model !== "editorial-seed-v1"
  );
}
export async function checkPolicyApproval(env: Env, p: Post) {
  const q = JSON.parse(p.quality_json);
  if (q.approval?.kind !== "policy") return;
  const current = await activePolicy(env);
  if (
    !current ||
    q.approval.policyHash !== current.hash ||
    q.approval.policyVersion !== current.policy.version ||
    q.approval.policyReference !== current.policy.approvalReference ||
    !eligible(p, current.policy) ||
    q.critic?.approved !== true ||
    q.critic?.factsSupported !== true ||
    q.critic?.originalVoice !== true
  )
    throw new Fault("autonomous_policy_revoked_or_ineligible", 409);
}
export async function reservePolicyCapacity(env: Env, p: Post) {
  const q = JSON.parse(p.quality_json);
  if (q.approval?.kind !== "policy") return;
  await checkPolicyApproval(env, p);
  const current = (await activePolicy(env))!;
  const existing = await one<{ policy_hash: string; local_day: string }>(
    env,
    "SELECT policy_hash,local_day FROM policy_slots WHERE post_id=?",
    p.id,
  );
  if (existing) {
    if (
      existing.policy_hash !== current.hash ||
      existing.local_day !== localDay(new Date())
    )
      throw new Fault("policy_capacity_revision_mismatch", 409);
    return;
  }
  const row = await env.DB.prepare(
    "INSERT INTO policy_slots SELECT ?,?,?,? WHERE (SELECT count(*) FROM policy_slots WHERE local_day=?)<? AND json_extract((SELECT value FROM settings WHERE id=1),'$.pause')=0 RETURNING post_id",
  )
    .bind(
      p.id,
      current.hash,
      localDay(new Date()),
      nowISO(),
      localDay(new Date()),
      current.policy.maxDaily,
    )
    .first();
  if (!row) throw new Fault("policy_daily_capacity_exhausted", 409);
}
export interface Critic {
  approved: boolean;
  factsSupported: boolean;
  originalVoice: boolean;
  reason: string;
}
export async function approveUnderPolicy(
  env: Env,
  p: Post,
  critic: Critic,
  model: string,
) {
  const active = await activePolicy(env);
  if (
    !active ||
    !eligible(p, active.policy) ||
    (await settings(env)).pause ||
    critic.approved !== true ||
    critic.factsSupported !== true ||
    critic.originalVoice !== true
  )
    return false;
  const current = await one<Post>(
    env,
    "SELECT * FROM posts WHERE id=? AND status='draft'",
    p.id,
  );
  if (!current || (await revisionHash(current)) !== (await revisionHash(p)))
    return false;
  const q = {
    ...JSON.parse(p.quality_json),
    critic: { ...critic, model, promptVersion: "critic-v1" },
    approval: {
      kind: "policy",
      policyHash: active.hash,
      policyVersion: active.policy.version,
      policyReference: active.policy.approvalReference,
    },
  };
  const result = await run(
    env,
    "UPDATE posts SET status='approved',approved_hash=?,quality_json=? WHERE id=? AND status='draft' AND text=? AND media_json=? AND scheduled_at=? AND campaign_link IS ? AND json_extract((SELECT value FROM settings WHERE id=1),'$.pause')=0",
    await revisionHash(p),
    JSON.stringify(q),
    p.id,
    p.text,
    p.media_json,
    p.scheduled_at,
    p.campaign_link,
  );
  return result.meta.changes === 1;
}
