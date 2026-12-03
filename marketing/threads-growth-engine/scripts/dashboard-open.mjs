// Local macOS convenience: secret passes through stdin only, never URL, argv or logs.
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { parseWranglerConfig } from "./deployment-guards.mjs";
const config = parseWranglerConfig(readFileSync("wrangler.jsonc", "utf8"));
const url = config.vars.PUBLIC_ORIGIN;
if (
  process.platform !== "darwin" ||
  !/^https:\/\/vail-threads-growth-review\.[a-z0-9-]+\.workers\.dev$/.test(url)
)
  throw Error("Expected the dedicated macOS REVIEW dashboard");
const token = readFileSync(".dev.vars", "utf8").match(
  /^ADMIN_TOKEN=(.+)$/m,
)?.[1];
if (!token)
  throw Error(
    "Existing local admin credential required; no credential generated or printed",
  );
if (spawnSync("/usr/bin/pbcopy", [], { input: token }).status !== 0)
  throw Error("Clipboard unavailable");
if (spawnSync("/usr/bin/open", [url]).status !== 0)
  throw Error("Browser unavailable");
console.log(
  "Opened " +
    url +
    "\nAdmin token copied locally. Choose Connect workspace and paste it into the token field. It stays in page memory.",
);
