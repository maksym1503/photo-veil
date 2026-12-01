// Registers/uploads ONLY the checked-in reviewed manifest. Local by default.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
const remote = process.argv.includes("--remote");
if (remote && !process.env.GROWTH_MEDIA_APPROVAL)
  throw Error("Owner approval reference required for remote asset upload.");
const provenance = JSON.parse(
  readFileSync("content/media-provenance.json", "utf8"),
);
const drafts = JSON.parse(readFileSync("content/calendar.json", "utf8"));
const assets = new Map(
  drafts.flatMap((p) => p.media_json).map((m) => [m.key, m]),
);
for (const m of assets.values()) {
  const file = "public/media/" + m.key;
  const bytes = readFileSync(file);
  if (
    createHash("sha256").update(bytes).digest("hex") !== m.sha256 ||
    bytes.length !== m.bytes
  )
    throw Error("Reviewed media changed: " + m.key);
  const result = spawnSync(
    "npx",
    [
      "wrangler",
      "r2",
      "object",
      "put",
      "vail-growth-reviewed-media/" + m.key,
      "--file",
      file,
      "--content-type",
      m.mime,
      remote ? "--remote" : "--local",
    ],
    {
      stdio: "inherit",
      env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
}
void provenance;
