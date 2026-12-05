import { certifyCanaryTelemetry } from "./canary-evidence.mjs";
// Existing isolated Worker only. No billing/subscription mutation, resource creation or content seed.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import {
  parseWranglerConfig,
  assertDedicatedConfig,
  certifyPlanEvidence,
  certifyDashboardPlanEvidence,
} from "./deployment-guards.mjs";
if (!process.argv.includes("--execute")) {
  console.log(
    "No deployment performed. Use --execute for paused REVIEW staging, or --execute --live for the authorized controlled LIVE gates.",
  );
  process.exit(0);
}
const live = process.argv.includes("--live"),
  accept = process.argv.includes("--accept-canary");
if (accept && !live) throw Error("Canary acceptance requires explicit --live");
const expectedAccount = "38fb0d48cb0beef413083f534b7cf090",
  expectedUser = "29299915606355199",
  name = "vail-threads-growth-review",
  logicalCanary = "vail-live-introduction-2026-12-03";
const recoveryPath = process.argv.includes("--recovery-canary")
  ? ".wrangler/recovery-canary.json"
  : null;
const recovery = recoveryPath
  ? JSON.parse(readFileSync(recoveryPath, "utf8"))
  : null;
const receiptPath = ".wrangler/intro-import-receipt.json";
const receipt = existsSync(receiptPath)
  ? JSON.parse(readFileSync(receiptPath, "utf8"))
  : null;
const canary =
  recovery?.postId ||
  (receipt?.result?.post_ids?.length === 1
    ? receipt.result.post_ids[0]
    : logicalCanary);
if (live && canary === logicalCanary)
  throw Error("Verified idempotent intro import receipt required");
const authorization = "owner-full-live-launch-2026-12-03";
const intro =
  "A small change of pace here: along with the things we follow, I’ll be sharing useful ways to be more intentional with the photos we post. First habit: check the corners. The shipping label, name badge, and open laptop rarely asked to join the picture.";
const config = parseWranglerConfig(readFileSync("wrangler.jsonc", "utf8"));
assertDedicatedConfig(config, expectedAccount);
const record = JSON.parse(
  readFileSync(".wrangler/free-review-resource.json", "utf8"),
);
if (
  record.accountId !== expectedAccount ||
  record.databaseId !== config.d1_databases[0].database_id ||
  record.worker !== name
)
  throw Error("Dedicated resource ownership mismatch");
const credential = JSON.parse(
  execFileSync("npx", ["wrangler", "auth", "token", "--json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }),
);
async function cf(path, method = "GET", body) {
  const r = await fetch("https://api.cloudflare.com/client/v4" + path, {
    method,
    headers: {
      Authorization: "Bearer " + credential.token,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json();
  if (!r.ok || !d.success)
    throw Error("Cloudflare guard failed HTTP " + r.status);
  return d.result;
}
const subscription = await fetch(
  "https://api.cloudflare.com/client/v4/accounts/" +
    expectedAccount +
    "/subscriptions",
  { headers: { Authorization: "Bearer " + credential.token } },
);
let plan;
try {
  plan = certifyPlanEvidence(
    subscription.ok ? await subscription.json() : null,
    JSON.parse(readFileSync(".wrangler/free-plan-attestation.json", "utf8")),
    expectedAccount,
  );
} catch (error) {
  // Positive paid API evidence must never be overridden by dashboard fallback.
  if (subscription.ok) throw error;
  plan = certifyDashboardPlanEvidence(
    JSON.parse(
      readFileSync(".wrangler/free-dashboard-observation.json", "utf8"),
    ),
    expectedAccount,
  );
}
const remote = await cf(
  "/accounts/" + expectedAccount + "/workers/scripts/" + name + "/settings",
);
const vars = Object.fromEntries(
  remote.bindings
    .filter((b) => b.type === "plain_text")
    .map((b) => [b.name, b.text]),
);
if (
  !["REVIEW", "LIVE"].includes(vars.MODE) ||
  vars.ZERO_COST !== "true" ||
  vars.AI_ENABLED !== "false" ||
  (vars.MODE === "REVIEW" && vars.LIVE_PUBLISHING !== "false") ||
  (vars.MODE === "LIVE" && vars.LIVE_PUBLISHING !== "true")
)
  throw Error("Existing service safety mismatch");
if (
  !remote.bindings.some(
    (b) => b.type === "d1" && b.name === "DB" && b.id === record.databaseId,
  )
)
  throw Error("Remote database binding mismatch");
for (const key of [
  "ADMIN_TOKEN",
  "TOKEN_ENCRYPTION_KEY",
  "THREADS_APP_ID",
  "THREADS_APP_SECRET",
  "CF_ANALYTICS_TOKEN",
])
  if (!remote.bindings.some((b) => b.type === "secret_text" && b.name === key))
    throw Error("Required existing secret missing: " + key);
const admin = readFileSync(".dev.vars", "utf8").match(
  /^ADMIN_TOKEN=(.+)$/m,
)?.[1];
if (!admin) throw Error("Local supported admin credential missing");
const origin = config.vars.PUBLIC_ORIGIN;
const stateResponse = await fetch(origin + "/api/state", {
  headers: { Authorization: "Bearer " + admin },
});
const state = await stateResponse.json();
if (
  !stateResponse.ok ||
  !state.settings.pause ||
  state.health.aiConfigured ||
  state.health.autonomousPolicy
)
  throw Error(
    "Pause service before controlled deployment; automatic policy must remain disabled",
  );
let verifiedGeneration;
if (live) {
  if (
    !state.accountContext.reviewed ||
    state.accountContext.account_id !== expectedUser ||
    state.connection?.user_id !== expectedUser ||
    Date.parse(state.connection.expires_at) <= Date.now() ||
    state.settings.dailyVolume !== 3 ||
    state.settings.linkTarget !== 1
  )
    throw Error("Reviewed identity/token/3-per-day policy mismatch");
  // Aliases are mutable display metadata; the reviewed immutable provider ID is authoritative.
  const identityResponse = await fetch(origin + "/api/accounts/verify", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + admin,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      account_id: expectedUser,
      expected_generation: state.accountContext.generation,
    }),
  });
  const identity = await identityResponse.json();
  if (
    !identityResponse.ok ||
    identity.verified !== true ||
    identity.account_id !== expectedUser ||
    identity.generation !== state.accountContext.generation
  )
    throw Error("Fresh official Threads identity verification failed");
  verifiedGeneration = identity.generation;

  const q = await cf(
    "/accounts/" +
      expectedAccount +
      "/d1/database/" +
      record.databaseId +
      "/query",
    "POST",
    {
      sql: "SELECT * FROM posts WHERE id=? OR status IN('publishing','ambiguous')",
      params: [canary],
    },
  );
  const posts = q[0].results,
    p = posts.find((p) => p.id === canary);
  if (posts.some((p) => ["publishing", "ambiguous"].includes(p.status)))
    throw Error(
      "Resolve all uncertain publication intent before live deployment",
    );
  const revision =
    p &&
    createHash("sha256")
      .update(
        JSON.stringify([
          p.text,
          p.media_json,
          p.scheduled_at,
          p.campaign_link,
          p.account_id ?? null,
        ]),
      )
      .digest("hex");
  let expectedText = intro;
  if (recovery) {
    const manifestBytes = readFileSync("content/launch-review.json");
    const manifest = JSON.parse(manifestBytes);
    const entries = Array.isArray(manifest) ? manifest : manifest.items;
    const reviewed = entries?.find((x) => x.id === canary);
    if (
      !reviewed?.editorially_cleared ||
      reviewed.final_text !== recovery.text ||
      createHash("sha256").update(manifestBytes).digest("hex") !==
        recovery.reviewManifestSha256 ||
      recovery.accountId !== expectedUser ||
      !Number.isFinite(Date.parse(recovery.startedAt))
    )
      throw Error(
        "Recovery canary does not match the individually reviewed inventory",
      );
    const first = await cf(
      "/accounts/" +
        expectedAccount +
        "/d1/database/" +
        record.databaseId +
        "/query",
      "POST",
      {
        sql: "SELECT status,remote_id,permalink FROM posts WHERE id=?",
        params: [receipt.result.post_ids[0]],
      },
    );
    if (
      first[0].results[0]?.status !== "published" ||
      !first[0].results[0]?.remote_id ||
      !first[0].results[0]?.permalink
    )
      throw Error("Original publication evidence must remain intact");
    expectedText = recovery.text;
  }
  if (
    !p ||
    p.account_id !== expectedUser ||
    p.text !== expectedText ||
    p.media_json !== "[]" ||
    p.campaign_link !== null ||
    p.approved_hash !== revision
  )
    throw Error("Exact authorized canary revision missing");
  if (accept) {
    const slots = await cf(
      "/accounts/" +
        expectedAccount +
        "/d1/database/" +
        record.databaseId +
        "/query",
      "POST",
      {
        sql: "SELECT * FROM publication_slots WHERE post_id=?",
        params: [canary],
      },
    );
    if (
      recovery &&
      Date.parse(state.health.provider.window_start) >
        Date.parse(recovery.startedAt)
    )
      throw Error(
        "Recovery telemetry must cover preparation as well as dispatch",
      );
    const evidence = certifyCanaryTelemetry(
      state.health.provider,
      p,
      slots[0].results[0],
    );
    writeFileSync(
      ".wrangler/accepted-canary-evidence.json",
      JSON.stringify(evidence, null, 2),
    );
  } else if (p.status !== "approved")
    throw Error(
      "Canary must be individually approved before first live deployment",
    );
}
let epochs;
try {
  epochs = await cf(
    "/accounts/" +
      expectedAccount +
      "/d1/database/" +
      record.databaseId +
      "/query",
    "POST",
    {
      sql: "SELECT * FROM live_activation WHERE account_id=?",
      params: [expectedUser],
    },
  );
} catch (error) {
  if (live) throw error;
  epochs = [{ results: [] }];
}
const epoch = epochs[0].results[0];
if (live && (!epoch || epoch.authorization_ref !== authorization))
  throw Error("Persistently arm the first LIVE epoch before activation");
const start =
  epoch?.first_live_at || vars.CF_MONITOR_START || new Date().toISOString();
config.vars = {
  ...config.vars,
  MODE: live ? "LIVE" : "REVIEW",
  LIVE_PUBLISHING: live ? "true" : "false",
  AI_ENABLED: "false",
  ZERO_COST: "true",
  OWNER_LIVE_APPROVAL: authorization,
  EXPECTED_THREADS_USER_ID: expectedUser,
  CF_ACCOUNT_ID: expectedAccount,
  CF_WORKER_NAME: name,
  CF_MONITOR_START: start,
  LIVE_CANARY_POST_ID: canary,
  LIVE_CANARY_ACCEPTED: accept ? "true" : "false",
};
config.main = resolve(config.main);
config.assets.directory = resolve(config.assets.directory);
config.d1_databases[0].migrations_dir = resolve(
  config.d1_databases[0].migrations_dir,
);
const path = ".wrangler/controlled-wrangler.json";
writeFileSync(path, JSON.stringify(config, null, 2));
function command(args) {
  const r = spawnSync("npx", ["wrangler", ...args, "--config", path], {
    stdio: "inherit",
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  });
  if (r.status !== 0)
    throw Error("Controlled deployment failed; no unpause attempted");
}
command(["d1", "migrations", "apply", name, "--remote"]);
command(["deploy"]);
const response = await fetch(origin + "/api/state", {
  headers: { Authorization: "Bearer " + admin },
});
const result = await response.json();
if (
  !response.ok ||
  result.health.mode !== (live ? "LIVE" : "REVIEW") ||
  result.health.liveConfigured !== live ||
  !result.settings.pause ||
  result.health.aiConfigured ||
  (live &&
    (!result.accountContext.reviewed ||
      result.accountContext.account_id !== expectedUser ||
      result.accountContext.generation !== verifiedGeneration))
)
  throw Error("Post-deploy safety acceptance failed; do not unpause");
writeFileSync(
  ".wrangler/controlled-deployment.json",
  JSON.stringify(
    {
      at: new Date().toISOString(),
      mode: config.vars.MODE,
      paused: true,
      origin,
      canaryAccepted: accept,
      authorization,
      freePlanEvidence: plan,
    },
    null,
    2,
  ),
);
console.log(
  "Controlled " +
    config.vars.MODE +
    " deployment verified; service remains paused. " +
    origin,
);
