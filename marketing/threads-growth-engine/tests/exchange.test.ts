import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { environment } from "./helpers";
import { run, one } from "../src/types";
import {
  importPackage,
  exportPerformance,
  validatePackage,
  FEATURE_FACTS,
  MAX_PACKAGE_BYTES,
} from "../src/exchange";
const future = () => new Date(Date.now() + 86400000).toISOString();
function pack(overrides: any = {}) {
  return {
    version: 1,
    package_id: "test-package-01",
    source: {
      kind: "dot",
      author: "Editorial workspace",
      reference: "repository:review/one.json",
    },
    created_at: new Date().toISOString(),
    strategy_version: "football-transition-v1",
    destination_account_id: null,
    drafts: [
      {
        id: "one",
        text: "The match photo is worth keeping. Before sharing it, check the ticket barcode visible on the table.",
        original_text:
          "The match photo is worth keeping. Before sharing it, check the ticket barcode visible on the table.",
        category: "everyday",
        feature_refs: [],
        media: [],
        scheduled_at: future(),
        topic: "Match day tickets",
        hook: "The match photo is worth keeping.",
        hook_type: "observation",
        style: "practical",
        audience: "US adults, inclusive 40–65+",
        campaign_link: null,
        quality: { notes: ["Illustrative, not a testimonial."] },
        approval_state: "unreviewed",
      },
    ],
    ...overrides,
  };
}
const rejects = (f: () => unknown | Promise<unknown>, code: string) =>
  assert.rejects(
    async () => f(),
    (e: any) => e.code === code,
  );
test("v1 import preserves source and original copy but creates fresh unapproved authority", async () => {
  const { env } = environment();
  const input = pack();
  const result = await importPackage(env, input);
  assert.equal(result.imported, 1);
  const p: any = await one(
    env,
    "SELECT * FROM posts WHERE id=?",
    result.post_ids[0],
  );
  assert.notEqual(p.id, input.drafts[0].id);
  assert.equal(p.original_text, input.drafts[0].original_text);
  assert.equal(p.status, "draft");
  assert.equal(p.approved_hash, null);
  assert.equal(p.remote_id, null);
  assert.equal(p.container_id, null);
  assert.equal(p.account_id, null);
  assert.equal(JSON.parse(p.source_json).source_draft_id, "one");
  assert.equal(p.strategy_version, input.strategy_version);
  assert.equal(JSON.parse(p.quality_json).humanReviewRequired, true);
});
test("idempotent canonical replay and changed package collision never duplicate writes", async () => {
  const { env } = environment();
  const input = pack();
  const first = await importPackage(env, input);
  const reordered = Object.fromEntries(Object.entries(input).reverse());
  const again = await importPackage(env, reordered);
  assert.equal(again.replayed, true);
  assert.deepEqual(again.post_ids, first.post_ids);
  input.drafts[0].topic = "Changed topic";
  await rejects(() => importPackage(env, input), "exchange_package_collision");
  assert.equal((await one<any>(env, "SELECT count(*) n FROM posts"))!.n, 1);
});
test("strict version, unknown authority fields, counts and byte caps are rejected", () => {
  for (const bad of [
    { version: 2 },
    { remote_id: "stolen" },
    { drafts: [] },
    { drafts: Array.from({ length: 11 }, () => pack().drafts[0]) },
    { source: { kind: "dot", author: "x", reference: "x", token: "secret" } },
  ])
    assert.throws(() => validatePackage(pack(bad)));
  const input = pack();
  (input.drafts[0] as any).critic = { approved: true };
  assert.throws(() => validatePackage(input));
  assert.throws(() =>
    validatePackage(pack({ strategy_version: "x".repeat(MAX_PACKAGE_BYTES) })),
  );
  const emoji = pack();
  emoji.drafts[0].text = "😀".repeat(126);
  assert.throws(() => validatePackage(emoji));
});
test("feature references alone cannot launder unsupported product assertions", () => {
  for (const copy of [
    "Veil detects every person who has viewed your photograph.",
    "Veil can recognize a football player by name.",
    "Veil removes all metadata without exception.",
  ]) {
    const input = pack();
    input.drafts[0].text = copy;
    input.drafts[0].feature_refs = ["face_blur"] as any;
    assert.throws(() => validatePackage(input));
  }
  const good = pack();
  good.drafts[0].category = "product";
  good.drafts[0].text =
    FEATURE_FACTS.face_blur[0] +
    " Review the picture before sharing it with a wider audience.";
  good.drafts[0].feature_refs = ["face_blur"] as any;
  assert.doesNotThrow(() => validatePackage(good));
  good.drafts[0].feature_refs = [];
  assert.throws(() => validatePackage(good));
});
test("entire package validates before writes: duplicates, peer similarity and unknown media", async () => {
  const { env } = environment();
  const input = pack();
  input.drafts.push({ ...input.drafts[0], id: "two" });
  await assert.rejects(importPackage(env, input));
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM exchange_imports"))!.n,
    0,
  );
  const other = pack();
  other.drafts[0].media = [
    { key: "missing.png", sha256: "a".repeat(64) },
  ] as any;
  await rejects(
    () => importPackage(env, other),
    "exchange_media_not_registered",
  );
  assert.equal((await one<any>(env, "SELECT count(*) n FROM posts"))!.n, 0);
});
test("registered media digest is resolved from registry; client cannot set approval or URLs", async () => {
  const { env } = environment();
  await run(
    env,
    "INSERT INTO media VALUES(?,?,?,?,?,?,?,1)",
    "card.png",
    "a".repeat(64),
    "image/png",
    1000,
    1080,
    1080,
    "Original educational card",
  );
  const input = pack();
  input.drafts[0].media = [{ key: "card.png", sha256: "a".repeat(64) }] as any;
  const result = await importPackage(env, input);
  const p: any = await one(
    env,
    "SELECT media_json FROM posts WHERE id=?",
    result.post_ids[0],
  );
  assert.equal(JSON.parse(p.media_json)[0].approved, true);
  const forged = pack({ package_id: "forged" });
  forged.drafts[0].text =
    "After a group gathering, choose a copy that keeps unrelated shipping labels out of the picture.";
  forged.drafts[0].media = [{ key: "card.png", sha256: "b".repeat(64) }] as any;
  await rejects(
    () => importPackage(env, forged),
    "exchange_media_not_registered",
  );
  const remote = pack();
  remote.drafts[0].media = [
    { key: "https://remote.example/photo.png", sha256: "a".repeat(64) },
  ] as any;
  assert.throws(() => validatePackage(remote));
  delete env.ZERO_COST;
  const oversized = pack({ package_id: "too-many-static-images" });
  oversized.drafts[0].media = Array.from({ length: 5 }, (_, i) => ({
    key: "card-" + i + ".png",
    sha256: "a".repeat(64),
  })) as any;
  await rejects(
    () => importPackage(env, oversized),
    "exchange_zero_cost_media_limit",
  );
});
test("account destinations require reviewed identity and switching fences every write", async () => {
  const { env } = environment();
  await rejects(
    () => importPackage(env, pack({ destination_account_id: "account-a" })),
    "exchange_destination_not_reviewed",
  );
  await run(
    env,
    "UPDATE account_context SET account_id='account-a',reviewed=1,generation=2 WHERE id=1",
  );
  const accepted = await importPackage(
    env,
    pack({ destination_account_id: "account-a" }),
  );
  assert.equal(accepted.account_id, "account-a");
  const next = pack({ package_id: "race-package" });
  next.drafts[0].text =
    "Before photographing the supporters scarf, move the envelope with the home address away from the table.";
  const batch = env.DB.batch.bind(env.DB);
  env.DB.batch = async (stmts: any) => {
    await run(
      env,
      "UPDATE account_context SET generation=generation+1 WHERE id=1",
    );
    return batch(stmts);
  };
  await rejects(
    () => importPackage(env, next),
    "exchange_account_context_changed",
  );
  assert.equal(
    await one(
      env,
      "SELECT package_id FROM exchange_imports WHERE package_id='race-package'",
    ),
    null,
  );
  assert.equal((await one<any>(env, "SELECT count(*) n FROM posts"))!.n, 1);
});
test("database conflict rolls back audit and all draft writes atomically", async () => {
  const { env, db } = environment();
  db.exec(
    "CREATE TRIGGER reject_exchange_draft BEFORE INSERT ON posts BEGIN SELECT RAISE(ABORT,'forced atomic failure'); END",
  );
  await rejects(() => importPackage(env, pack()), "exchange_import_conflict");
  assert.equal((await one<any>(env, "SELECT count(*) n FROM posts"))!.n, 0);
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM exchange_imports"))!.n,
    0,
  );
});
test("account-scoped JSON/Markdown exports whitelist actual evidence without reply identities or authority", async () => {
  const { env } = environment();
  const result = await importPackage(env, pack());
  await run(
    env,
    "INSERT INTO snapshots VALUES(?,?,?,?,?)",
    "sample",
    result.post_ids[0],
    24,
    new Date().toISOString(),
    JSON.stringify({ views: 12, likes: null, private: "forbidden" }),
  );
  await run(
    env,
    "INSERT INTO replies(id,post_id,text,username,classification,observed_at) VALUES(?,?,?,?,?,?)",
    "reply",
    result.post_ids[0],
    "secret audience reply",
    "private_handle",
    "positive_feedback",
    new Date().toISOString(),
  );
  const out: any = await exportPerformance(env, null);
  assert.equal(out.version, 1);
  assert.equal(out.snapshots[0].metrics.views, 12);
  assert.equal(out.snapshots[0].metrics.likes, null);
  assert.equal(out.posts.length, 1);
  const encoded = JSON.stringify(out);
  assert.ok(
    !encoded.includes("private_handle") &&
      !encoded.includes("secret audience reply") &&
      !encoded.includes("forbidden") &&
      !encoded.includes("token_cipher"),
  );
  const md = await exportPerformance(env, null, "md");
  assert.match(md as string, /## Snapshots/);
  await rejects(
    () => exportPerformance(env, "other"),
    "exchange_export_account_mismatch",
  );
});
test("ten-post football transition example pair validates and imports as unreviewed only", async () => {
  const { env } = environment();
  const example = JSON.parse(
    readFileSync(
      new URL(
        "../content/exchange/football-transition-v1.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  assert.equal(validatePackage(example).drafts.length, 10);
  const imported = await importPackage(env, example);
  assert.equal(imported.imported, 10);
  const md = readFileSync(
    new URL("../content/exchange/football-transition-v1.md", import.meta.url),
    "utf8",
  );
  for (const draft of example.drafts) assert.ok(md.includes(draft.text));
});
