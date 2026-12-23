// Feed exclusively allowlisted topic names and counts to the on-device model.
// The generated rows remain private source material for lab-art and the planner.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { scenes } from "../src/lab/scenes";
import { localScenes } from "../src/lab/local";
import { validateFeatureClaims } from "../src/exchange";
import { quality } from "../src/content";
import { contentHash } from "../src/security";
const topics = [...new Set(scenes.map((x) => x[1]))];
const history = scenes.flatMap((x) => [x[2], x[3]]);
const file = process.argv[2];
const signals = file ? JSON.parse(readFileSync(file, "utf8")) : {};
const evidence = (signals.performance?.mature?.groups || []).filter(
  (g: any) =>
    g.dimension === "topic" &&
    topics.includes(g.value) &&
    Number.isSafeInteger(g.n) &&
    g.n > 0 &&
    Number.isFinite(g.score),
);
const topic = evidence[0]?.value ?? topics[localScenes.length % topics.length];
const prompt =
  "Create a fresh scenario about " +
  topic +
  ". " +
  (evidence.length
    ? "A prior topic had " +
      evidence[0].n +
      " measured posts. The result is exploratory."
    : "No reliable topic preference yet.") +
  " Vary the situation. Avoid these prior objects: " +
  scenes
    .filter((x) => x[1] === topic)
    .map((x) => x[0])
    .join(", ");
const output = spawnSync("swift", ["scripts/lab-ideas.swift"], {
  input: prompt,
  encoding: "utf8",
  stdio: ["pipe", "pipe", "inherit"],
});
if (output.status !== 0) process.exit(output.status ?? 1);
const { joke, tip, lettering } = JSON.parse(output.stdout);
for (const text of [joke, tip]) {
  if (
    typeof text !== "string" ||
    text.length > 180 ||
    /[@#<>]|https?:|\b(?:i|we|guarantee|you must)\b/i.test(text) ||
    !quality(text, history).pass
  )
    throw Error("Rejected local copy");
  validateFeatureClaims({ text, feature_refs: [], category: "everyday" });
  history.push(text);
}
if (
  typeof lettering !== "string" ||
  !/^[a-zA-Z ]{3,22}\|[a-zA-Z ]{3,22}$/.test(lettering)
)
  throw Error("Invalid two-line artwork");
const slug = "idea" + (await contentHash(joke)).slice(0, 12);
localScenes.push([slug, topic, joke, tip, lettering]);
writeFileSync(
  "src/lab/local.ts",
  "// Optional local model output. Each row still needs exact owner approval in the Lab.\nexport const localScenes: [string,string,string,string,string][] = " +
    JSON.stringify(localScenes, null, 2) +
    ";\n",
);
console.log(
  "Prepared one private concept. Review the diff, then run npm run lab:art and npm run check.",
);
