// Build a temporary dedicated deployment profile. Never persist credentials or
// override the publishing approval. Wrangler keeps the existing server vars.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { assertDedicatedConfig } from "./deployment-guards.mjs";
const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
assertDedicatedConfig(config, "38fb0d48cb0beef413083f534b7cf090");
const deploy = process.argv.includes("--deploy-live");
const withAI = process.argv.includes("--dedicated-ai");
const scope = config.vars.EXPECTED_THREADS_USER_ID + "/0";
const autoPosts = process.argv.includes("--autonomous-posts");
const autoReplies = process.argv.includes("--authorized-replies");
if (
  config.limits.cpu_ms !== 100 ||
  config.vars.WORKERS_PAID !== "true" ||
  config.d1_databases[0].database_id !==
    "75a15acb-aff2-4730-8919-af657e7d8008" ||
  config.vars.EXPECTED_THREADS_USER_ID !== "29299915606355199" ||
  config.triggers.crons.join() !== "*/5 * * * *"
)
  throw Error("Unexpected production profile");
const wrangler = "node_modules/.bin/wrangler";
function read(...args) {
  return JSON.parse(
    execFileSync(wrangler, [...args, "--json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }),
  );
}
if (deploy) {
  const deployment = read("deployments", "list").at(-1);
  if (
    deployment.versions.length !== 1 ||
    deployment.versions[0].version_id !== process.env.LAB_EXPECTED_VERSION
  )
    throw Error("Review the current deployment before release.");
  if (withAI) {
    const { token } = read("auth", "token");
    const result = await fetch(
      "https://api.cloudflare.com/client/v4/accounts/" +
        config.account_id +
        "/workers/scripts",
      { headers: { Authorization: "Bearer " + token }, redirect: "error" },
    );
    const scripts = await result.json();
    if (
      !result.ok ||
      !scripts.success ||
      scripts.result?.length !== 1 ||
      scripts.result[0].id !== config.name ||
      scripts.result_info?.total_count > 1
    )
      throw Error("Dedicated account inventory could not be verified");
  }
  const bindings = read("versions", "view", deployment.versions[0].version_id)
    .resources.bindings;
  const live = Object.fromEntries(
    bindings
      .filter((x) => x.type === "plain_text")
      .map((x) => [x.name, x.text]),
  );
  if (
    live.MODE !== "LIVE" ||
    live.LIVE_PUBLISHING !== "true" ||
    !live.OWNER_LIVE_APPROVAL ||
    live.ZERO_COST !== "true" ||
    live.AI_ENABLED !== "false" ||
    live.EXPECTED_THREADS_USER_ID !== config.vars.EXPECTED_THREADS_USER_ID ||
    bindings.some((x) => x.name === "LAB_VERIFIED_SCOPES") ||
    [live.LAB_POST_AUTHORITY, live.LAB_REPLY_AUTHORITY].some(
      (value) => value && value !== scope,
    ) ||
    !bindings.some(
      (x) => x.type === "d1" && x.id === config.d1_databases[0].database_id,
    )
  )
    throw Error("Current production gates differ from the approved release.");
}
config.main = "../src/worker.ts";
config.assets.directory = "../public";
config.d1_databases[0].migrations_dir = "../migrations";
Object.assign(config.vars, {
  MODE: "LIVE",
  LIVE_PUBLISHING: "true",
  LAB_AI_ALLOWANCE: withAI ? scope : "",
  LAB_POST_AUTHORITY: autoPosts ? scope : "",
  LAB_REPLY_AUTHORITY: autoReplies ? scope : "",
  CF_ACCOUNT_ID: config.account_id,
});
if (withAI) config.ai = { binding: "LAB_AI" };
const file = ".wrangler/lab-release.jsonc";
mkdirSync(".wrangler", { recursive: true });
writeFileSync(file, JSON.stringify(config, null, 2), { mode: 0o600 });
try {
  execFileSync(
    wrangler,
    [
      "deploy",
      "-c",
      file,
      "--keep-vars",
      ...(deploy ? [] : ["--dry-run", "--outdir", ".wrangler/lab-bundle"]),
    ],
    { stdio: "inherit" },
  );
} finally {
  rmSync(file, { force: true });
}
