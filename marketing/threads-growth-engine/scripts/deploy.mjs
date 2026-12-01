// Build review artifact by default. Remote execution requires an explicit owner reference.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
const execute = process.argv.includes("--execute");
if (execute && !process.env.GROWTH_DEPLOY_APPROVAL)
  throw Error(
    "Set GROWTH_DEPLOY_APPROVAL to the owner authorization reference before remote deployment.",
  );
const databaseId = readFileSync("wrangler.jsonc", "utf8").match(
  /"database_id"\s*:\s*"([^"]+)"/,
)?.[1];
if (execute && (!databaseId || databaseId.includes("REPLACE")))
  throw Error("Configure an isolated D1 database first.");
const args = [
  "wrangler",
  "deploy",
  "--var",
  "MODE:REVIEW",
  "--var",
  "LIVE_PUBLISHING:false",
  "--var",
  "AI_ENABLED:false",
  ...(!execute ? ["--dry-run", "--outdir", ".wrangler/review-build"] : []),
];
const result = spawnSync("npx", args, {
  stdio: "inherit",
  env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
});
process.exit(result.status ?? 1);
