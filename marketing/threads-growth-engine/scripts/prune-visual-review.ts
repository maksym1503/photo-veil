/** Read-only production queue snapshot first: npx tsx scripts/refresh-visual-queue.ts. */
import { readFileSync, writeFileSync } from "node:fs";
import { hash } from "../src/security";
import { visualExclusion, type VisualBatch } from "../src/visuals";
import type { Post } from "../src/types";
const file = "public/visual-review/batch.json";
const raw = readFileSync(file, "utf8");
const batch = JSON.parse(raw) as VisualBatch;
const snapshot = JSON.parse(
  readFileSync(".wrangler/visual-audit-current.json", "utf8"),
);
if (
  snapshot.identity.id !== batch.account_id ||
  snapshot.generation !== batch.generation ||
  Date.now() - Date.parse(snapshot.at) > 300000
)
  throw Error("A fresh snapshot of the same reviewed account is required");
const excluded = [...(batch.excluded_targets || [])];
const retained = batch.replacements.filter((r) => {
  const reason = visualExclusion(
    snapshot.posts.find((p: Post) => p.id === r.target_id),
  );
  if (!reason || reason === "in_flight") return true;
  excluded.push({ target_id: r.target_id, reason });
  return false;
});
if (retained.length !== batch.replacements.length) {
  batch.source_digest ||= await hash(raw);
  batch.replacements = retained;
  batch.excluded_targets = excluded;
  writeFileSync(file, JSON.stringify(batch, null, 2) + "\n");
}
console.log(
  JSON.stringify({
    retained: retained.length,
    excluded,
    assetsPreserved: batch.media.length,
    productionWrites: 0,
  }),
);
