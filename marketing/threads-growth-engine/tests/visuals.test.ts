import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { environment, active, post, admin } from "./helpers";
import {
  visualReview,
  activateVisuals,
  visualMix,
  type VisualBatch,
} from "../src/visuals";
import { hash, revisionHash, mediaSignature } from "../src/security";
import { one, rows, run, type Post } from "../src/types";
import { handle } from "../src/worker";
import { claim, processPost } from "../src/publisher";
import { Meta } from "../src/meta";
import { validateMedia, quality } from "../src/content";
const copy = JSON.parse(
  readFileSync(
    new URL("../content/visuals/copy.json", import.meta.url),
    "utf8",
  ),
);
async function fixture() {
  const { env, db } = environment();
  env.ZERO_COST = "true";
  env.WORKERS_PAID = "true";
  env.MEDIA_BACKEND = "assets";
  await active(env);
  await run(
    env,
    "UPDATE account_context SET account_id='owner123',reviewed=1 WHERE id=1",
  );
  const bytes = new TextEncoder().encode("test-only-image-fixture");
  const m = {
    key: "visual-first/test.jpg",
    sha256: await hash("test-only-image-fixture"),
    mime: "image/jpeg",
    width: 1440,
    height: 1800,
    bytes: bytes.length,
    alt: "Fictional photograph edited in the actual Veil app.",
    approved: true,
    feature_refs: ["face_blur"],
    sources: ["test-only synthetic fixture"],
  };
  const b: VisualBatch = {
    version: 1,
    id: "visual-test",
    account_id: "owner123",
    generation: 0,
    created_at: new Date().toISOString(),
    media: [m],
    replacements: [],
  };
  let n = 0;
  for (let day = 1; day <= 3; day++)
    for (let slot = 0; slot < 3; slot++) {
      const p = await post(env, {
        id: "target-" + n,
        account_id: "owner123",
        text: "Existing independently reviewed caption " + n,
        scheduled_at: new Date(
          Date.now() + day * 86400000 + slot * 3600000,
        ).toISOString(),
      });
      await run(
        env,
        "UPDATE posts SET account_id='owner123',approved_hash=? WHERE id=?",
        await revisionHash({ ...p, account_id: "owner123" }),
        p.id,
      );
      if (day === 1 || slot < 2)
        b.replacements.push({
          target_id: p.id,
          target_revision: await revisionHash({ ...p, account_id: "owner123" }),
          text: Object.values(copy)
            .flat()
            .map((x: any) => x[2])[n] as string,
          category: "everyday",
          feature_refs: ["face_blur"],
          media_keys: [m.key],
        });
      n++;
    }
  env.ASSETS = {
    fetch: async (req: Request) =>
      new URL(req.url).pathname.endsWith("batch.json")
        ? Response.json(b)
        : new Response(bytes, { headers: { "Content-Type": "image/jpeg" } }),
  } as unknown as Fetcher;
  return { env, db, b, bytes };
}
const input = (r: any) => ({
  batch_id: r.batch.id,
  digest: r.digest,
  review_reference: "owner reviewed the exact gallery",
});
test("Gallery preview leaves original live queue untouched; two/day alone is below70%", async () => {
  const { env } = await fixture();
  const before = await rows(env, "SELECT * FROM posts");
  const r = await visualReview(env);
  assert.equal(r.active.visual, 0);
  assert.equal(r.proposed.visual, 7);
  assert.equal(r.proposed.total, 9);
  assert.equal(r.conflicts.length, 0);
  assert.deepEqual(await rows(env, "SELECT * FROM posts"), before);
  assert.equal(
    visualMix([
      {
        status: "approved",
        scheduled_at: new Date(Date.now() + 86400000).toISOString(),
        media_json: "[]",
        campaign_link: null,
      },
    ]).ratio,
    0,
  );
});
test("Owner-reviewed activation is atomic, binds exact new revisions, preserves schedule and pause, and replays safely", async () => {
  const { env } = await fixture();
  const before = await rows<Post>(env, "SELECT * FROM posts ORDER BY id");
  const r = await visualReview(env);
  const result = await activateVisuals(env, input(r));
  assert.equal(result.activated, 7);
  const after = await rows<Post>(env, "SELECT * FROM posts ORDER BY id");
  assert.deepEqual(
    after.map((p) => [p.id, p.scheduled_at, p.campaign_link]),
    before.map((p) => [p.id, p.scheduled_at, p.campaign_link]),
  );
  for (const p of after) assert.equal(p.approved_hash, await revisionHash(p));
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM operation_guards")).n,
    0,
  );
  assert.equal((await activateVisuals(env, input(r))).replayed, true);
});
test("Stale target, changed account, ownerless request and tampered digest cannot activate", async () => {
  for (const scenario of ["target", "account", "owner", "digest"]) {
    const { env } = await fixture();
    const r = await visualReview(env);
    const req = input(r);
    if (scenario === "target")
      await run(
        env,
        "UPDATE posts SET text='Changed independently' WHERE id=?",
        r.batch.replacements[0].target_id,
      );
    if (scenario === "account")
      await run(env, "UPDATE account_context SET generation=generation+1");
    if (scenario === "owner") req.review_reference = "";
    if (scenario === "digest") req.digest = "tampered";
    await assert.rejects(() => activateVisuals(env, req));
    assert.equal((await one<any>(env, "SELECT count(*) n FROM media")).n, 0);
  }
});
test("Concurrent target claim or unrelated calendar edit rolls back all replacements and registrations", async () => {
  for (const scenario of ["claim", "other-post"]) {
    const { env } = await fixture();
    const r = await visualReview(env),
      native = env.DB;
    env.DB = {
      ...native,
      batch: async (stmts: any[]) => {
        if (scenario === "claim")
          await native
            .prepare("UPDATE posts SET lease_until=?,lease_owner=? WHERE id=?")
            .bind(
              new Date(Date.now() + 60000).toISOString(),
              "competing",
              r.batch.replacements.at(-1)!.target_id,
            )
            .run();
        else
          await native
            .prepare("UPDATE posts SET status='cancelled' WHERE id='target-8'")
            .run();
        return native.batch(stmts);
      },
    } as D1Database;
    await assert.rejects(
      () => activateVisuals(env, input(r)),
      /visual_activation_conflict_no_changes/,
    );
    assert.equal((await one<any>(env, "SELECT count(*) n FROM media")).n, 0);
    assert.equal(
      (
        await one<any>(
          env,
          "SELECT count(*) n FROM posts WHERE strategy_version='visual-first-v1'",
        )
      ).n,
      0,
    );
  }
});
test("Wrong media bytes and an extra promotional URL are rejected before writes", async () => {
  for (const scenario of ["bytes", "link"]) {
    const { env, b } = await fixture();
    if (scenario === "bytes") b.media[0].sha256 = "a".repeat(64);
    else
      b.replacements[0].text +=
        " https://apps.apple.com/us/app/blur-watermark-metadata/id6822230720";
    const r = await visualReview(env);
    await assert.rejects(() => activateVisuals(env, input(r)));
    assert.equal((await one<any>(env, "SELECT count(*) n FROM media")).n, 0);
  }
});
test("Video delivery authenticates signed URLs and supports verified byte ranges", async () => {
  const { env } = await fixture();
  const data = new TextEncoder().encode("0000ftyp-test-video");
  const m = {
    key: "clip.mp4",
    sha256: await hash("0000ftyp-test-video"),
    mime: "video/mp4",
    width: 720,
    height: 1280,
    bytes: data.length,
    alt: "A real screen recording in the Veil editor.",
    approved: true,
  };
  await run(
    env,
    "INSERT INTO media VALUES(?,?,?,?,?,?,?,?)",
    m.key,
    m.sha256,
    m.mime,
    m.bytes,
    m.width,
    m.height,
    m.alt,
    1,
  );
  env.ASSETS = { fetch: async () => new Response(data) } as unknown as Fetcher;
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const sig = await mediaSignature(env, m.key, m.sha256, expires);
  const url = `https://growth.example/delivery/${m.key}?expires=${expires}&sha=${m.sha256}&sig=${encodeURIComponent(sig)}`;
  const r = await handle(
    new Request(url, { headers: { Range: "bytes=4-7" } }),
    env,
  );
  assert.equal(r.status, 206);
  assert.equal(await r.text(), "ftyp");
  assert.equal(r.headers.get("Content-Range"), `bytes 4-7/${data.length}`);
  assert.equal(
    (await handle(new Request(url, { headers: { Range: "bytes=999-" } }), env))
      .status,
    416,
  );
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.pause',json('true'))",
  );
  await assert.rejects(
    () => handle(new Request(url), env),
    /media_delivery_disabled/,
  );
  assert.equal(validateMedia({ ...m, mime: "image/jpeg" }), false);
});
test("Single video uses official VIDEO/video_url creation and keeps image paths unchanged", async () => {
  const { env } = await fixture();
  const m = {
    key: "clip.mp4",
    sha256: "b".repeat(64),
    mime: "video/mp4",
    width: 720,
    height: 1280,
    bytes: 1000,
    alt: "Real Veil screen recording, fictional sample photo.",
    approved: true,
  };
  await run(
    env,
    "INSERT INTO media VALUES(?,?,?,?,?,?,?,?)",
    m.key,
    m.sha256,
    m.mime,
    m.bytes,
    m.width,
    m.height,
    m.alt,
    1,
  );
  const p = await post(env, {
    account_id: "owner123",
    media_json: JSON.stringify([m]),
  });
  await run(
    env,
    "UPDATE posts SET account_id='owner123',approved_hash=? WHERE id=?",
    await revisionHash({ ...p, account_id: "owner123" }),
    p.id,
  );
  await run(
    env,
    "INSERT INTO meta_quota VALUES(?,?,?,?,?)",
    "owner123",
    0,
    0,
    250,
    new Date().toISOString(),
  );
  let created = false;
  const api = new Meta("mock", "owner123", (async (_u: any, init: any) => {
    assert.equal(init.body.get("media_type"), "VIDEO");
    assert.match(init.body.get("video_url"), /delivery\/clip\.mp4/);
    assert.equal(init.body.has("image_url"), false);
    created = true;
    return Response.json({ id: "video-container" });
  }) as typeof fetch);
  await processPost(env, (await claim(env, p.id))!, api);
  assert.equal(created, true);
});
test("Every actual replacement caption passes current content checks", () => {
  const b = JSON.parse(
    readFileSync(
      new URL("../public/visual-review/batch.json", import.meta.url),
      "utf8",
    ),
  );
  const prior: string[] = [];
  for (const p of b.replacements) {
    const q = quality(p.text, prior, p.category);
    assert.equal(q.pass, true, p.target_id + ":" + q.issues.join(","));
    prior.push(p.text);
  }
  assert.ok(b.media.length >= 30);
  assert.ok(b.media.filter((m: any) => m.mime === "video/mp4").length >= 1);
});

test("Validate-only exercises the real complete batch path without registration or approval", async () => {
  const { env } = await fixture();
  const r = await visualReview(env);
  const before = await rows(env, "SELECT * FROM posts");
  const result = await activateVisuals(env, {
    ...input(r),
    validate_only: true,
  });
  assert.equal(result.activation_performed, false);
  assert.equal((await one<any>(env, "SELECT count(*) n FROM media")).n, 0);
  assert.deepEqual(await rows(env, "SELECT * FROM posts"), before);
});

test("Published targets are excluded, remaining captions/assets stay exact, and stale approval never carries forward", async () => {
  const { env, b } = await fixture();
  const initial = await visualReview(env);
  assert.equal((await visualReview(env)).digest, initial.digest);
  const saved = structuredClone(b);
  await run(
    env,
    "UPDATE posts SET status='published',published_at=scheduled_at WHERE id='target-0'",
  );
  const next = await visualReview(env);
  assert.deepEqual(next.excluded, [
    { target_id: "target-0", reason: "published" },
  ]);
  assert.deepEqual(next.batch.replacements, saved.replacements.slice(1));
  assert.deepEqual(next.batch.media, saved.media);
  assert.equal(next.conflicts.length, 0);
  assert.equal(next.proposed.ratio, 6 / 8);
  assert.notEqual(next.digest, initial.digest);
  await assert.rejects(
    () => activateVisuals(env, input(initial)),
    /visual_gallery_revision_changed/,
  );
  assert.equal((await activateVisuals(env, input(next))).activated, 6);
  await run(
    env,
    "UPDATE posts SET status='published',published_at=scheduled_at WHERE id='target-1'",
  );
  assert.equal((await visualReview(env)).activated, true);
});

test("Elapsed exclusions refresh digest; a future caption edit remains a blocking conflict", async () => {
  const { env } = await fixture();
  const initial = await visualReview(env);
  await run(
    env,
    "UPDATE posts SET scheduled_at=? WHERE id='target-0'",
    new Date(Date.now() - 1000).toISOString(),
  );
  const next = await visualReview(env);
  assert.equal(next.excluded[0].reason, "elapsed");
  assert.notEqual(next.digest, initial.digest);
  await run(
    env,
    "UPDATE posts SET text='An independent future edit' WHERE id='target-1'",
  );
  const edited = await visualReview(env);
  assert.deepEqual(edited.conflicts, ["target-1"]);
  assert.equal(edited.can_activate, false);
  await assert.rejects(
    () => activateVisuals(env, input(edited)),
    /visual_targets_changed/,
  );
});

test("Pruning below70% preserves coverage only after fresh explicit approval", async () => {
  const { env } = await fixture();
  await run(
    env,
    "UPDATE posts SET status='published',published_at=scheduled_at WHERE id IN ('target-0','target-1','target-2')",
  );
  const r = await visualReview(env);
  assert.equal(r.batch.replacements.length, 4);
  assert.equal(r.proposed.ratio, 4 / 6);
  assert.ok(r.coverage_warning);
  assert.equal(r.pruning_coverage_exception, true);
  await run(
    env,
    "UPDATE posts SET text='Retained unrelated calendar edit' WHERE id='target-8'",
  );
  await assert.rejects(
    () => activateVisuals(env, input(r)),
    /visual_gallery_revision_changed/,
  );
  const fresh = await visualReview(env);
  assert.equal((await activateVisuals(env, input(fresh))).activated, 4);
});

test("An exhausted batch is not reported as activated and cannot be approved", async () => {
  const { env } = await fixture();
  await run(
    env,
    "UPDATE posts SET status='published',published_at=scheduled_at",
  );
  const r = await visualReview(env);
  assert.equal(r.batch.replacements.length, 0);
  assert.equal(r.activated, false);
  assert.equal(r.can_activate, false);
  assert.equal(r.approval_state, "nothing_remaining");
  await assert.rejects(
    () => activateVisuals(env, input(r)),
    /visual_no_remaining_targets/,
  );
});

test("A temporary publishing claim is excluded dynamically and returns after safe release", async () => {
  const { env, b } = await fixture();
  const initial = await visualReview(env);
  await run(
    env,
    "UPDATE posts SET status='processing',lease_owner='publisher' WHERE id='target-0'",
  );
  const claimed = await visualReview(env);
  assert.equal(claimed.excluded[0].reason, "in_flight");
  assert.equal(b.replacements.length, 7);
  await run(
    env,
    "UPDATE posts SET status='approved',lease_owner=NULL WHERE id='target-0'",
  );
  const released = await visualReview(env);
  assert.equal(released.batch.replacements.length, 7);
  assert.equal(released.digest, initial.digest);
});
