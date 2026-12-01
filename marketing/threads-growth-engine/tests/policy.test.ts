import { test } from "node:test";
import assert from "node:assert/strict";
import { environment, active, post } from "./helpers";
import {
  activePolicy,
  approveUnderPolicy,
  checkPolicyApproval,
  reservePolicyCapacity,
} from "../src/policy";
import { Post, run, one } from "../src/types";
import { quality } from "../src/content";
import { revisionHash } from "../src/security";
async function configured() {
  const { env } = environment();
  await active(env);
  env.OWNER_AUTONOMOUS_APPROVAL = "owner-reviewed-policy-v1";
  env.AUTO_APPROVAL_POLICY_JSON = JSON.stringify({
    version: 1,
    approvalReference: "owner-reviewed-policy-v1",
    categories: ["everyday"],
    allowLinks: false,
    allowMedia: false,
    maxDaily: 1,
    minScore: 100,
  });
  return env;
}
async function generated(env: any, text?: string) {
  const p = await post(env, text ? { text } : {});
  await run(
    env,
    "UPDATE posts SET status='draft',approved_hash=NULL,model='test-model',quality_json=? WHERE id=?",
    JSON.stringify({
      ...quality(p.text),
      version: "rules-v1",
      candidatesEvaluated: 3,
    }),
    p.id,
  );
  return (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!;
}
const critic = {
  approved: true,
  factsSupported: true,
  originalVoice: true,
  reason: "Supported by supplied product facts; natural copy.",
};
test("autonomous policy defaults off and malformed/unsupported policy cannot activate", async () => {
  const { env } = environment();
  assert.equal(await activePolicy(env), null);
  await active(env);
  env.OWNER_AUTONOMOUS_APPROVAL = "ref";
  for (const policy of [
    "{}",
    "null",
    "[1]",
    "bad",
    JSON.stringify({ version: 2, approvalReference: "ref" }),
  ]) {
    env.AUTO_APPROVAL_POLICY_JSON = policy;
    assert.equal(await activePolicy(env), null);
  }
});
test("policy requires matching separate owner reference and live gate", async () => {
  const env = await configured();
  assert.ok(await activePolicy(env));
  env.OWNER_AUTONOMOUS_APPROVAL = "another";
  assert.equal(await activePolicy(env), null);
  env.OWNER_AUTONOMOUS_APPROVAL = "owner-reviewed-policy-v1";
  env.LIVE_PUBLISHING = "false";
  assert.equal(await activePolicy(env), null);
});
test("critic rejection, pause, unapproved links and old editorial drafts stay human-reviewed", async () => {
  const env = await configured();
  const p = await generated(env);
  assert.equal(
    await approveUnderPolicy(
      env,
      p,
      { ...critic, factsSupported: false },
      "test-model",
    ),
    false,
  );
  const editorial = { ...p, model: "editorial-v1" };
  assert.equal(
    await approveUnderPolicy(env, editorial, critic, "test-model"),
    false,
  );
  const linked = {
    ...p,
    text:
      p.text +
      " https://apps.apple.com/us/app/blur-watermark-metadata/id6822230720",
  };
  assert.equal(
    await approveUnderPolicy(env, linked, critic, "test-model"),
    false,
  );
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.pause',json('true'))",
  );
  assert.equal(await approveUnderPolicy(env, p, critic, "test-model"), false);
});
test("approved generated revision binds policy hash and revocation blocks publication", async () => {
  const env = await configured();
  const p = await generated(env);
  assert.equal(await approveUnderPolicy(env, p, critic, "test-model"), true);
  const saved = (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!;
  assert.equal(saved.approved_hash, await revisionHash(saved));
  await checkPolicyApproval(env, saved);
  const q = JSON.parse(saved.quality_json);
  assert.equal(q.critic.promptVersion, "critic-v1");
  assert.equal(q.approval.policyVersion, 1);
  env.AUTO_APPROVAL_POLICY_JSON = env.AUTO_APPROVAL_POLICY_JSON!.replace(
    '"maxDaily":1',
    '"maxDaily":2',
  );
  await assert.rejects(() => checkPolicyApproval(env, saved), /policy_revoked/);
  env.AUTO_APPROVAL_POLICY_JSON = "";
  await assert.rejects(() => checkPolicyApproval(env, saved), /policy_revoked/);
});
test("daily automatic publication capacity is atomic across competing eligible jobs", async () => {
  const env = await configured();
  const a = await generated(env);
  const b = await generated(
    env,
    "Before sharing a kitchen photo, give the paperwork on the counter a quick look.",
  );
  for (const p of [a, b])
    await approveUnderPolicy(env, p, critic, "test-model");
  const posts = await Promise.all(
    [a, b].map((p) => one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id)),
  );
  const outcomes = await Promise.allSettled(
    posts.map((p) => reservePolicyCapacity(env, p!)),
  );
  assert.equal(outcomes.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM policy_slots")).n,
    1,
  );
});
test("stale generated revision cannot gain policy approval after editing", async () => {
  const env = await configured();
  const p = await generated(env);
  await run(
    env,
    "UPDATE posts SET text='Another completely revised post for a different use case.' WHERE id=?",
    p.id,
  );
  assert.equal(await approveUnderPolicy(env, p, critic, "test-model"), false);
});
test("previous-day capacity cannot be reused after a prepublication crash", async () => {
  const env = await configured();
  const p = await generated(env);
  await approveUnderPolicy(env, p, critic, "test-model");
  const saved = (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!;
  await reservePolicyCapacity(env, saved);
  await run(
    env,
    "UPDATE policy_slots SET local_day='2000-01-01' WHERE post_id=?",
    p.id,
  );
  await assert.rejects(
    () => reservePolicyCapacity(env, saved),
    /capacity_revision_mismatch/,
  );
});
