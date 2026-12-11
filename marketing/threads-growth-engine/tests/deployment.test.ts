import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import {
  certifyFreeSubscriptions,
  certifyPlanEvidence,
  parseWranglerConfig,
  assertDedicatedConfig,
  assertExistingReview,
} from "../scripts/deployment-guards.mjs";
test("deployment rejects absent, unknown, paginated and paid plan evidence", () => {
  for (const r of [
    { success: true, result: [] },
    { success: true, result: [{ price: 0, rate_plan: { id: "new-unknown" } }] },
    {
      success: true,
      result: [
        { price: 5, rate_plan: { id: "paid", public_name: "Workers Paid" } },
      ],
    },
  ])
    assert.throws(() => certifyFreeSubscriptions(r));
  const free = {
    id: "proof",
    price: 0,
    state: "Provisioned",
    rate_plan: { id: "free", public_name: "Workers Free", is_contract: false },
  };
  assert.equal(
    certifyFreeSubscriptions({ success: true, result: [free] }).price,
    0,
  );
  assert.throws(() =>
    certifyFreeSubscriptions({
      success: true,
      result: [free],
      result_info: { total_pages: 2, total_count: 2 },
    }),
  );
});
test("deployment refuses resource identities and existing live services", () => {
  const c = parseWranglerConfig(
    readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"),
  );
  assert.doesNotThrow(() =>
    assertDedicatedConfig(c, c.account_id || "account"),
  );
  assert.throws(() =>
    assertDedicatedConfig({ ...c, name: "native-app" }, "account"),
  );
  assert.throws(() =>
    assertExistingReview({ bindings: [] }, null, "account", "database"),
  );
  const record = {
    accountId: "account",
    databaseId: "database",
    worker: "vail-threads-growth-review",
  };
  assert.throws(() =>
    assertExistingReview(
      { bindings: [{ type: "plain_text", name: "MODE", text: "LIVE" }] },
      record,
      "account",
      "database",
    ),
  );
});
test("production free config disables competing cron and paid AI for Actions execution", () => {
  const c = parseWranglerConfig(
    readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"),
  );
  assert.equal(c.vars.ZERO_COST, "true");
  assert.equal(c.vars.AI_ENABLED, "false");
  assert.equal(c.vars.LIVE_PUBLISHING, "false");
  assert.equal(c.r2_buckets, undefined);
  assert.deepEqual(c.triggers.crons, []);
  assert.equal(c.vars.PUBLISHER_EXECUTOR, "github-actions");
});

test("account-bound recent owner evidence is accepted only with explicit provenance", () => {
  const now = Date.now();
  const evidence = {
    version: 1,
    accountId: "veil-account",
    plan: "Workers Free",
    location: "Workers & Pages → Plans",
    observedAt: new Date(now).toISOString(),
    owner: "test-owner",
    reference: "Synthetic test confirmation, not live account evidence",
    scope: "vail-threads-growth-review",
  };
  const r = certifyPlanEvidence(null, evidence, "veil-account", now) as any;
  assert.equal(r.source, "owner-attested dashboard evidence");
  assert.equal(r.apiVerified, false);
  for (const patch of [
    { accountId: "wrong" },
    { plan: "Free website" },
    { location: "Domains" },
    { reference: "" },
    { scope: "native-app" },
    { observedAt: new Date(now - 86400001).toISOString() },
    { observedAt: new Date(now + 600000).toISOString() },
  ])
    assert.throws(() =>
      certifyPlanEvidence(null, { ...evidence, ...patch }, "veil-account", now),
    );
  assert.throws(() => certifyPlanEvidence(null, null, "veil-account", now));
  assert.throws(() =>
    certifyPlanEvidence(
      {
        success: true,
        result: [{ price: 5, rate_plan: { public_name: "Workers Paid" } }],
      },
      evidence,
      "veil-account",
      now,
    ),
  );
});

test("zero-price or missing-price Workers Paid evidence cannot be overridden by attestation", () => {
  const now = Date.now();
  const e = {
    version: 1,
    accountId: "veil",
    plan: "Workers Free",
    location: "Workers & Pages → Plans",
    observedAt: new Date(now).toISOString(),
    owner: "test-owner",
    reference: "Synthetic test confirmation only",
    scope: "vail-threads-growth-review",
  };
  for (const rate of [
    {
      price: 0,
      rate_plan: { id: "workers_paid", public_name: "Workers Paid" },
    },
    { rate_plan: { public_name: "Workers Paid" } },
    { rate_plan: { id: "workers_standard" } },
  ])
    assert.throws(() =>
      certifyPlanEvidence({ success: true, result: [rate] }, e, "veil", now),
    );
});

test("remote D1 seed avoids unsupported SQL transactions and preserves unapproved content", () => {
  const seed = execFileSync(
    process.execPath,
    ["--import", "tsx", "scripts/seed.ts"],
    { encoding: "utf8" },
  );
  assert.doesNotMatch(seed, /(?:BEGIN TRANSACTION|COMMIT;|SAVEPOINT)/);
  assert.equal((seed.match(/INSERT OR IGNORE INTO posts\(/g) || []).length, 98);
  assert.equal((seed.match(/INSERT OR IGNORE INTO media\(/g) || []).length, 6);
  assert.equal((seed.match(/'draft',NULL\);/g) || []).length, 98);
});
test("authenticated dashboard fallback is narrow, fresh and account bound", async () => {
  const { certifyDashboardPlanEvidence } =
    await import("../scripts/deployment-guards.mjs");
  const accountId = "a".repeat(32);
  const now = Date.now();
  const observation = {
    version: 1,
    accountId,
    url: "https://dash.cloudflare.com/" + accountId + "/workers/plans",
    source: "authenticated official Cloudflare dashboard",
    observedAt: new Date(now).toISOString(),
    plan: "Workers Free",
    price: 0,
    current: true,
    documentSha256: "b".repeat(64),
    excerpt:
      "Workers plans\nFree\n$0\nFor personal use and simple applications\nCurrent plan",
  };
  assert.equal(
    certifyDashboardPlanEvidence(observation, accountId, now).price,
    0,
  );
  for (const change of [
    { accountId: "other" },
    { price: 5 },
    { current: false },
    { plan: "Workers Paid" },
    { observedAt: new Date(now - 3600001).toISOString() },
    { url: "https://evil.example/" },
  ])
    assert.throws(() =>
      certifyDashboardPlanEvidence(
        { ...observation, ...change },
        accountId,
        now,
      ),
    );
});
