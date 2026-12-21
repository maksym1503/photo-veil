import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const bytes = readFileSync("content/launch-review.json"),
  source = JSON.parse(bytes);
const intro =
  "A small change of pace here: along with the things we follow, I’ll be sharing useful ways to be more intentional with the photos we post. First habit: check the corners. The shipping label, name badge, and open laptop rarely asked to join the picture.";
const texts = [
  intro,
  ...source.cleared_inventory_order.map((id) => {
    const r = source.items.find((r) => r.id === id);
    if (!r?.editorially_cleared || typeof r.final_text !== "string")
      throw Error("Missing reviewed text");
    return r.final_text;
  }),
];
if (
  texts.length !== 85 ||
  new Set(texts).size !== 85 ||
  texts.some((t) => t.length > 2048)
)
  throw Error("Invalid bounded text corpus");
const hash = (x) => createHash("sha256").update(x).digest("hex");
const output =
  "// Generated deterministic text inputs only. No quality, approval or account verdicts.\n" +
  "// Provenance: versioned editorial text plus owner-authorized public introductory copy.\n" +
  "export const EDITORIAL_SOURCE_SHA256=" +
  JSON.stringify(hash(bytes)) +
  ";\n" +
  "export const EDITORIAL_CORPUS_SHA256=" +
  JSON.stringify(hash(JSON.stringify(texts))) +
  ";\n" +
  "export const EDITORIAL_TEXT_CORPUS: readonly string[]=Object.freeze(" +
  JSON.stringify(texts, null, 2) +
  ");\n";
if (process.argv.includes("--check")) {
  if (readFileSync("src/editorial-corpus.ts", "utf8") !== output)
    throw Error("Editorial corpus drift; regenerate reviewed text inputs");
  console.log(
    "Verified85 exact text inputs and provenance hashes; no approval semantics.",
  );
} else {
  writeFileSync("src/editorial-corpus.ts", output);
  console.log("Generated85 text inputs, sha256 " + hash(JSON.stringify(texts)));
}
