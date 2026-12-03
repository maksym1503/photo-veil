// Zero-cost static media verification. Nothing is uploaded to an R2/billing service.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
if (process.argv.includes("--remote"))
  throw Error(
    "R2 upload is disabled. Reviewed static assets ship with the free Worker deployment.",
  );
const assets = JSON.parse(
  readFileSync("content/media-provenance.json", "utf8"),
);
for (const m of assets) {
  const bytes = readFileSync("public/media/" + m.key);
  if (createHash("sha256").update(bytes).digest("hex") !== m.sha256)
    throw Error("Reviewed media changed: " + m.key);
}
console.log(
  "Verified " + assets.length + " reviewed static assets. No provider calls.",
);
