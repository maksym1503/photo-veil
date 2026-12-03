/** Prints review-only SQL. Does not connect to a provider, execute SQL, or publish. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { quality } from "../src/content";

type Media = {
  key: string;
  sha256: string;
  mime: string;
  bytes: number;
  width: number;
  height: number;
  alt: string;
  approved: boolean;
};
type Draft = {
  id: string;
  text: string;
  category: string;
  topic: string;
  hook: string;
  hook_type: string;
  style: string;
  scheduled_at: string;
  campaign_link: string | null;
  media_json: Media[];
  model: string;
};
const root = new URL("../", import.meta.url);
const drafts = JSON.parse(
  readFileSync(new URL("content/calendar.json", root), "utf8"),
) as Draft[];
const sql = (value: unknown): string =>
  value === null || value === undefined
    ? "NULL"
    : typeof value === "number"
      ? String(value)
      : `'${String(value).replaceAll("'", "''")}'`;
const hash = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
if (drafts.length !== 98)
  throw Error("Expected exactly 98 editorial seed drafts.");
const hashes = new Set<string>();
const media = new Map<string, Media>();
for (const p of drafts) {
  if (
    !p.id ||
    !p.text ||
    p.text.length > 500 ||
    !Number.isFinite(Date.parse(p.scheduled_at))
  )
    throw Error(`Invalid draft: ${p.id}`);
  const contentHash = hash(p.text.toLowerCase().replace(/\s+/g, " ").trim());
  if (hashes.has(contentHash)) throw Error(`Duplicate draft: ${p.id}`);
  hashes.add(contentHash);
  for (const a of p.media_json) {
    if (!/^[a-z0-9-]+\.png$/.test(a.key) || !a.approved)
      throw Error(`Unapproved media: ${a.key}`);
    const data = readFileSync(
      fileURLToPath(new URL(`public/media/${a.key}`, root)),
    );
    if (hash(data) !== a.sha256 || data.byteLength !== a.bytes)
      throw Error(`Media differs from approved seed: ${a.key}`);
    media.set(a.key, a);
  }
}
const lines = [
  "-- Veil editorial review seed: all posts remain draft; INSERT OR IGNORE preserves existing edits.",
];
for (const a of media.values())
  lines.push(
    `INSERT OR IGNORE INTO media(key,sha256,mime,bytes,width,height,alt,approved) VALUES(${[a.key, a.sha256, a.mime, a.bytes, a.width, a.height, a.alt, 1].map(sql).join(",")});`,
  );
for (const p of drafts) {
  const columns = [
    "id",
    "text",
    "category",
    "topic",
    "hook",
    "hook_type",
    "style",
    "scheduled_at",
    "campaign_link",
    "media_json",
    "model",
    "content_hash",
    "quality_json",
    "original_text",
    "source_json",
    "strategy_version",
    "status",
    "approved_hash",
  ];
  const values = [
    p.id,
    p.text,
    p.category,
    p.topic,
    p.hook,
    p.hook_type,
    p.style,
    p.scheduled_at,
    p.campaign_link,
    JSON.stringify(p.media_json),
    p.model,
    hash(p.text.toLowerCase().replace(/\s+/g, " ").trim()),
    JSON.stringify({
      ...quality(
        p.text,
        drafts.filter((other) => other.id !== p.id).map((other) => other.text),
        p.category,
      ),
      version: "rules-v1",
      humanReviewRequired: true,
      source: "review-calendar-2026-12-01",
    }),
    p.text,
    JSON.stringify({
      kind: "repository",
      reference: "codex-editorial-seed-v1",
      author: "Codex session",
    }),
    "transition-v1",
    "draft",
    null,
  ];
  lines.push(
    `INSERT OR IGNORE INTO posts(${columns.join(",")}) VALUES(${values.map(sql).join(",")});`,
  );
}
// D1 remote file imports provide atomic rollback; explicit SQL transactions are unsupported.
process.stdout.write(lines.join("\n") + "\n");
