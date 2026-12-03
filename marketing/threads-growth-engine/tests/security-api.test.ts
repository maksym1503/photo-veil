import { test } from "node:test";
import assert from "node:assert/strict";
import { environment, active, post, admin } from "./helpers";
import worker, { handle, postAction } from "../src/worker";
import {
  seal,
  unseal,
  makeState,
  consumeState,
  revisionHash,
} from "../src/security";
import { run, one, settings, Post } from "../src/types";
import { meta } from "../src/meta";
import { weekly } from "../src/analytics";
test("unauthorized and missing admin secret fail closed, public asset exact allowlist", async () => {
  const { env } = environment();
  for (const path of [
    "/api/state",
    "/media/a.png",
    "/%6dedia/a.png",
    "/media%2Fa.png",
    "/random",
  ]) {
    const r = await worker.fetch(
      new Request("https://growth.example" + path),
      env,
    );
    assert.ok([401, 404].includes(r.status), path);
  }
  assert.equal((await handle(admin(env, "/api/state"), env)).status, 200);
  env.ADMIN_TOKEN = "";
  assert.equal((await worker.fetch(admin(env, "/api/state"), env)).status, 401);
});
test("AES-GCM rejects tamper and account substitution", async () => {
  const { env } = environment();
  const cipher = await seal(env, "never-log-this-token", "owner123");
  assert.equal(await unseal(env, cipher, "owner123"), "never-log-this-token");
  assert.ok(!cipher.includes("never-log"));
  await assert.rejects(() => unseal(env, cipher, "another"));
  await assert.rejects(() =>
    unseal(env, cipher.slice(0, -5) + "AAAAA", "owner123"),
  );
});
test("OAuth state is session-bound, expires and consumes once", async () => {
  const { env } = environment();
  const s = await makeState(env);
  assert.equal(await consumeState(env, s.state, "wrong-session"), false);
  assert.equal(await consumeState(env, s.state, s.session), true);
  assert.equal(await consumeState(env, s.state, s.session), false);
  const expired = await makeState(env);
  await run(env, "UPDATE oauth_states SET expires_at='2000-01-01'");
  assert.equal(await consumeState(env, expired.state, expired.session), false);
});
test("missing and expired Threads credentials block egress", async () => {
  const { env } = environment();
  await assert.rejects(() => meta(env), /threads_not_connected/);
  await run(
    env,
    "INSERT INTO credentials VALUES(1,?,?,?,?,?)",
    "owner123",
    "test",
    await seal(env, "token", "owner123"),
    "2000",
    "2001",
  );
  await assert.rejects(() => meta(env), /token_expired/);
  env.EXPECTED_THREADS_USER_ID = "another";
  await assert.rejects(() => meta(env), /account_mismatch/);
});
test("edits invalidate exact text/media/schedule approval and clear old lease", async () => {
  const { env } = environment();
  const p = await post(env, {
    scheduled_at: new Date(Date.now() + 86400000).toISOString(),
  });
  await run(
    env,
    "UPDATE posts SET lease_owner='stale',lease_until='2000' WHERE id=?",
    p.id,
  );
  await postAction(env, p.id, {
    action: "edit",
    expected_revision: await revisionHash(p),
    text: "When sharing a home photo, take a look at the mail on the counter.",
  });
  const updated = (await one<Post>(
    env,
    "SELECT * FROM posts WHERE id=?",
    p.id,
  ))!;
  assert.equal(updated.approved_hash, null);
  assert.equal(updated.status, "draft");
  assert.equal(updated.lease_owner, null);
  assert.equal(updated.lease_until, null);
  await postAction(env, p.id, {
    action: "approve",
    expected_revision: await revisionHash(updated),
  });
  const approved = (await one<Post>(
    env,
    "SELECT * FROM posts WHERE id=?",
    p.id,
  ))!;
  assert.equal(approved.approved_hash, await revisionHash(approved));
});
test("active publishing lease prevents edit/cancel race", async () => {
  const { env } = environment();
  const p = await post(env);
  await run(
    env,
    "UPDATE posts SET lease_owner=?,lease_until=? WHERE id=?",
    "worker",
    new Date(Date.now() + 60000).toISOString(),
    p.id,
  );
  await assert.rejects(
    async () =>
      postAction(env, p.id, {
        action: "cancel",
        expected_revision: await revisionHash(p),
      }),
    /post_busy/,
  );
});
test("settings patches and weekly learning cannot overwrite emergency pause", async () => {
  const { env } = environment();
  await active(env);
  await handle(admin(env, "/api/settings", "PUT", { pause: true }), env);
  await Promise.all([
    handle(admin(env, "/api/settings", "PUT", { dailyVolume: 5 }), env),
    weekly(env),
  ]);
  const s = await settings(env);
  assert.equal(s.pause, true);
  assert.equal(s.dailyVolume, 5);
  const r = await worker.fetch(
    admin(env, "/api/settings", "PUT", { model: "unpriced-model" }),
    env,
  );
  assert.equal(r.status, 400);
  assert.equal((await settings(env)).model, "");
});
test("authorized acquisition imports real zero, suppressed null and no duplicate row", async () => {
  const { env } = environment();
  const b = {
    start_date: "2026-11-01",
    end_date: "2026-11-07",
    campaign: "threads",
    metric: "downloads",
    value: 0,
    source: "App Store Connect export: owner-report.csv",
  };
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await handle(admin(env, "/api/acquisition", "POST", b), env)).status,
      200,
    );
  const row = await one<any>(env, "SELECT * FROM acquisition");
  assert.equal(row.value, 0);
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM acquisition")).n,
    1,
  );
  await handle(
    admin(env, "/api/acquisition", "POST", { ...b, suppressed: true }),
    env,
  );
  assert.equal((await one<any>(env, "SELECT * FROM acquisition")).value, null);
});
test("disconnect atomically pauses and deletes token", async () => {
  const { env } = environment();
  await active(env);
  await handle(admin(env, "/api/connection", "DELETE"), env);
  assert.equal((await settings(env)).pause, true);
  assert.equal(await one(env, "SELECT * FROM credentials"), null);
});
test("dashboard state exposes no credential ciphertext or admin secret and emits security headers", async () => {
  const { env } = environment();
  await run(
    env,
    "INSERT INTO credentials VALUES(1,?,?,?,?,?)",
    "owner123",
    "brand",
    "cipher-secret",
    "2026",
    "2027",
  );
  const r = await worker.fetch(admin(env, "/api/state"), env);
  const text = await r.text();
  assert.ok(!text.includes("cipher-secret"));
  assert.ok(!text.includes(env.ADMIN_TOKEN!));
  assert.match(
    r.headers.get("Content-Security-Policy")!,
    /frame-ancestors 'none'/,
  );
  assert.equal(r.headers.get("Cache-Control"), "no-store");
});
test("stale tab cannot approve a revision it never reviewed", async () => {
  const { env } = environment();
  const p = await post(env, {
    scheduled_at: new Date(Date.now() + 86400000).toISOString(),
  });
  const old = await revisionHash(p);
  await postAction(env, p.id, {
    action: "edit",
    expected_revision: old,
    text: "A quick check of the return label can keep your street address out of a photo.",
  });
  await assert.rejects(
    () => postAction(env, p.id, { action: "approve", expected_revision: old }),
    /revision_conflict/,
  );
  assert.equal(
    (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!.status,
    "draft",
  );
});
test("adding and removing saved links updates promotional accounting", async () => {
  const { env } = environment();
  const p = await post(env, {
    scheduled_at: new Date(Date.now() + 86400000).toISOString(),
  });
  const url =
    "https://apps.apple.com/us/app/blur-watermark-metadata/id6822230720";
  await postAction(env, p.id, {
    action: "edit",
    expected_revision: await revisionHash(p),
    text: "Vail can help blur a face before you share a photo. " + url,
  });
  let saved = (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!;
  assert.equal(saved.campaign_link, url);
  await postAction(env, p.id, {
    action: "edit",
    expected_revision: await revisionHash(saved),
    text: "Vail can help blur a face before you share a photo.",
  });
  saved = (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!;
  assert.equal(saved.campaign_link, null);
});
test("dashboard JSON mutations reject null/array bodies cleanly", async () => {
  const { env } = environment();
  for (const b of [null, []]) {
    const req = new Request("https://growth.example/api/settings", {
      method: "PUT",
      headers: {
        Authorization: "Bearer " + env.ADMIN_TOKEN,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(b),
    });
    assert.equal((await worker.fetch(req, env)).status, 400);
  }
});
