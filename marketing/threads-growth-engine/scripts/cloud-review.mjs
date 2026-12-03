import {
  certifyPlanEvidence,
  parseWranglerConfig,
  assertDedicatedConfig,
  assertExistingReview,
} from "./deployment-guards.mjs";
// Supported Wrangler OAuth + public Cloudflare REST only. No billing/checkout endpoint.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
const execute = process.argv.includes("--execute");
if (!execute) {
  const r = spawnSync(
    "npx",
    [
      "wrangler",
      "deploy",
      "--dry-run",
      "--outdir",
      ".wrangler/free-review-build",
    ],
    {
      stdio: "inherit",
      env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    },
  );
  process.exit(r.status ?? 1);
}
// Token is obtained through the documented CLI, retained only in this process, never printed.
let credential;
try {
  credential = JSON.parse(
    execFileSync("npx", ["wrangler", "auth", "token", "--json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    }),
  );
} catch {
  throw Error(
    "Cloudflare login required. Run: npx wrangler login. Never paste credentials into chat.",
  );
}
if (!credential.token)
  throw Error(
    "Use Wrangler OAuth/API token authentication; legacy global keys are not supported.",
  );
async function api(path, method = "GET", body) {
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
    throw Error(
      "Cloudflare verification failed for " +
        path +
        " (HTTP " +
        r.status +
        "); no plan upgrade attempted.",
    );
  return d.result;
}
const accounts = await api("/accounts");
const requested = process.env.CLOUDFLARE_ACCOUNT_ID;
if (accounts.length !== 1 && !requested)
  throw Error("Set CLOUDFLARE_ACCOUNT_ID to the intended existing account ID.");
const account = accounts.find((a) => !requested || a.id === requested);
if (!account) throw Error("Intended account not accessible.");
const rawSubscriptions = await fetch(
  "https://api.cloudflare.com/client/v4/accounts/" +
    account.id +
    "/subscriptions",
  { headers: { Authorization: "Bearer " + credential.token } },
);
const subscriptionEvidence = await rawSubscriptions.json();
const evidencePath = ".wrangler/free-plan-attestation.json";
const ownerEvidence = existsSync(evidencePath)
  ? JSON.parse(readFileSync(evidencePath, "utf8"))
  : null;
const freeEvidence = certifyPlanEvidence(
  rawSubscriptions.ok ? subscriptionEvidence : null,
  ownerEvidence,
  account.id,
);
const name = "vail-threads-growth-review";
const config = parseWranglerConfig(readFileSync("wrangler.jsonc", "utf8"));
assertDedicatedConfig(config, account.id);
const subdomain = await api("/accounts/" + account.id + "/workers/subdomain");
if (!subdomain.subdomain || !/^[a-z0-9-]+$/.test(subdomain.subdomain))
  throw Error(
    "Existing workers.dev subdomain required; no domain registration attempted.",
  );
const url = "https://" + name + "." + subdomain.subdomain + ".workers.dev";
config.vars.PUBLIC_ORIGIN = url;
config.vars.OAUTH_REDIRECT_URI = url + "/oauth/callback";
const scripts = await api("/accounts/" + account.id + "/workers/scripts");
const existingWorker = scripts.find((s) => s.id === name);
const recordPath = ".wrangler/free-review-resource.json";
const record = existsSync(recordPath)
  ? JSON.parse(readFileSync(recordPath, "utf8"))
  : null;
const existing = await api(
  "/accounts/" + account.id + "/d1/database?name=vail-threads-growth-review",
);
let database = existing.find((d) => d.name === "vail-threads-growth-review");
if (
  database &&
  (!record ||
    record.accountId !== account.id ||
    record.databaseId !== database.uuid)
)
  throw Error(
    "Existing database ownership not established; no migration/secret/deploy performed",
  );
if (existingWorker) {
  if (!database)
    throw Error(
      "Existing Worker without dedicated database; refusing mutation",
    );
  const settings = await api(
    "/accounts/" + account.id + "/workers/scripts/" + name + "/settings",
  );
  assertExistingReview(settings, record, account.id, database.uuid);
}
if (!database)
  database = await api("/accounts/" + account.id + "/d1/database", "POST", {
    name: "vail-threads-growth-review",
  });
mkdirSync(".wrangler", { recursive: true });
writeFileSync(
  recordPath,
  JSON.stringify(
    {
      accountId: account.id,
      databaseId: database.uuid,
      worker: name,
      freeEvidence,
    },
    null,
    2,
  ) + "\n",
);
config.account_id = account.id;
config.d1_databases[0].database_name = "vail-threads-growth-review";
config.d1_databases[0].database_id = database.uuid;
writeFileSync("wrangler.jsonc", JSON.stringify(config, null, 2) + "\n");
const env = { ...process.env, WRANGLER_SEND_METRICS: "false" };
function command(args, input) {
  const r = spawnSync("npx", ["wrangler", ...args], {
    env,
    input,
    stdio: input ? ["pipe", "inherit", "inherit"] : "inherit",
  });
  if (r.status !== 0)
    throw Error("Wrangler command failed; live publishing remains disabled.");
}
command([
  "d1",
  "migrations",
  "apply",
  "vail-threads-growth-review",
  "--remote",
]);
const seed = execFileSync("node_modules/.bin/tsx", ["scripts/seed.ts"], {
  encoding: "utf8",
});
mkdirSync(".wrangler", { recursive: true });
writeFileSync(".wrangler/review-seed.sql", seed);
command([
  "d1",
  "execute",
  "vail-threads-growth-review",
  "--remote",
  "--file",
  ".wrangler/review-seed.sql",
]);
// Initial deployment has no credentials and fails closed until supported secret commands finish.
const local = readFileSync(".dev.vars", "utf8");
const admin =
  local.match(/^ADMIN_TOKEN=(.+)$/m)?.[1] ||
  randomBytes(32).toString("base64url");
const encryption =
  local.match(/^TOKEN_ENCRYPTION_KEY=(.+)$/m)?.[1] ||
  randomBytes(32).toString("base64");
command(["deploy"]);
if (!existingWorker) command(["secret", "put", "ADMIN_TOKEN"], admin + "\n");
if (!existingWorker)
  command(["secret", "put", "TOKEN_ENCRYPTION_KEY"], encryption + "\n");
const response = await fetch(url + "/api/state", {
  headers: { Authorization: "Bearer " + admin },
});
const state = await response.json();
if (
  !response.ok ||
  state.health.mode !== "REVIEW" ||
  !state.settings.pause ||
  state.health.liveConfigured ||
  state.health.autonomousPolicy ||
  state.posts.some((p) => p.remote_id)
)
  throw Error("Remote REVIEW acceptance failed; do not activate.");
const allPosts = [...state.posts];
let offset = state.posts.length === 30 ? 30 : null;
while (offset !== null) {
  const pageResponse = await fetch(
    url +
      "/api/posts/page?offset=" +
      offset +
      "&generation=" +
      state.accountContext.generation,
    {
      headers: { Authorization: "Bearer " + admin },
    },
  );
  if (!pageResponse.ok)
    throw Error("Remote draft pagination acceptance failed");
  const page = await pageResponse.json();
  allPosts.push(...page.posts);
  offset = page.nextOffset;
}
if (
  allPosts.length !== 98 ||
  allPosts.some((p) => p.remote_id || p.approved_hash || p.status !== "draft")
)
  throw Error(
    "Remote full-calendar REVIEW acceptance failed; do not activate.",
  );
if ((await fetch(url + "/api/state")).status !== 401)
  throw Error("Remote authentication acceptance failed.");
writeFileSync(
  ".wrangler/remote-review-acceptance.json",
  JSON.stringify(
    {
      url,
      at: new Date().toISOString(),
      mode: state.health.mode,
      paused: state.settings.pause,
      posts: allPosts.length,
      freePlanEvidence: freeEvidence,
      remoteCpuVerified: false,
    },
    null,
    2,
  ),
);
console.log(
  "Secured REVIEW deployment: " +
    url +
    "; remote CPU metrics still require measurement.",
);
