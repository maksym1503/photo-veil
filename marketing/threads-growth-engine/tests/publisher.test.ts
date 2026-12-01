import { test } from "node:test";
import assert from "node:assert/strict";
import { environment, active, post } from "./helpers";
import { Meta } from "../src/meta";
import { claim, processPost, tick, reconcile } from "../src/publisher";
import { Post, Fault, one, run } from "../src/types";
import { revisionHash } from "../src/security";
function api(fetcher: (url: URL, init: RequestInit) => Promise<Response>) {
  return new Meta("mock-secret", "owner123", ((url: any, init: any) =>
    fetcher(new URL(url), init)) as typeof fetch);
}
const response = (d: any, status = 200) =>
  new Response(JSON.stringify(d), {
    status,
    headers: { "Content-Type": "application/json" },
  });
test("atomic conditional claim gives exactly one concurrent worker a job", async () => {
  const { env } = environment();
  const p = await post(env);
  const results = await Promise.all([
    claim(env, p.id),
    claim(env, p.id),
    claim(env, p.id),
  ]);
  assert.equal(results.filter(Boolean).length, 1);
});
test("review default and emergency pause perform zero Meta calls", async () => {
  for (const live of [false, true]) {
    const { env } = environment();
    if (live) {
      await active(env);
      await run(
        env,
        "UPDATE settings SET value=json_set(value,'$.pause',json('true'))",
      );
    }
    const p = await post(env);
    let calls = 0;
    await processPost(
      env,
      (await claim(env, p.id))!,
      api(async () => {
        calls++;
        return response({});
      }),
    );
    assert.equal(calls, 0);
    assert.equal(
      (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!.status,
      "approved",
    );
  }
});
test("text container persists, processing waits, then one confirmed publication", async () => {
  const { env } = environment();
  await active(env);
  const p = await post(env);
  let publishes = 0;
  let ready = false;
  const mocked = api(async (u, init) => {
    if (u.pathname.endsWith("threads_publishing_limit"))
      return response({
        data: [{ quota_usage: 0, config: { quota_total: 250 } }],
      });
    if (u.pathname.endsWith("/threads")) {
      assert.equal(
        new URLSearchParams(init.body as any).get("media_type"),
        "TEXT",
      );
      return response({ id: "container" });
    }
    if (u.pathname.endsWith("threads_publish")) {
      publishes++;
      return response({ id: "remote-post" });
    }
    if (u.pathname.endsWith("/container"))
      return response({ status: ready ? "FINISHED" : "IN_PROGRESS" });
    if (u.pathname.endsWith("/remote-post"))
      return response({ permalink: "https://www.threads.com/@vail/post/test" });
    throw Error("unexpected");
  });
  await processPost(env, (await claim(env, p.id))!, mocked);
  let saved = (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!;
  assert.equal(saved.status, "processing");
  assert.equal(saved.container_id, "container");
  assert.equal(publishes, 0);
  await processPost(env, (await claim(env, p.id))!, mocked);
  assert.equal(publishes, 0);
  ready = true;
  await processPost(env, (await claim(env, p.id))!, mocked);
  saved = (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!;
  assert.equal(saved.status, "published");
  assert.equal(saved.remote_id, "remote-post");
  assert.match(saved.permalink!, /threads.com/);
  assert.equal(publishes, 1);
  assert.equal(await claim(env, p.id), null);
});
test("uncertain final publication is blocked and never automatically retried", async () => {
  const { env } = environment();
  await active(env);
  const p = await post(env);
  await run(
    env,
    "UPDATE posts SET status='processing',container_id='container' WHERE id=?",
    p.id,
  );
  let publishes = 0;
  const mocked = api(async (u) => {
    if (u.pathname.endsWith("/container"))
      return response({ status: "FINISHED" });
    if (u.pathname.endsWith("threads_publish")) {
      publishes++;
      throw new Error("network dropped after server accepted");
    }
    throw Error("unexpected");
  });
  await processPost(env, (await claim(env, p.id))!, mocked);
  const saved = (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!;
  assert.equal(saved.status, "ambiguous");
  assert.equal(publishes, 1);
  assert.equal(await claim(env, p.id), null);
});
test("reconciliation requires container PUBLISHED and one exact own-post match", async () => {
  const { env } = environment();
  const p = await post(env);
  await run(
    env,
    "UPDATE posts SET status='ambiguous',container_id='container' WHERE id=?",
    p.id,
  );
  const mocked = api(async (u) =>
    u.pathname.endsWith("/container")
      ? response({ status: "PUBLISHED" })
      : response({
          data: [
            {
              id: "confirmed",
              text: p.text,
              timestamp: new Date().toISOString(),
              permalink: "https://www.threads.com/@vail/post/confirmed",
            },
          ],
        }),
  );
  assert.equal((await reconcile(env, p.id, mocked)).resolved, true);
  assert.equal(
    (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!.remote_id,
    "confirmed",
  );
});
test("transient prepublication failure persists bounded retry, permanent failure terminates", async () => {
  for (const [http, code, status] of [
    [429, 4, "approved"],
    [400, 100, "failed"],
  ] as const) {
    const { env } = environment();
    await active(env);
    const p = await post(env);
    await processPost(
      env,
      (await claim(env, p.id))!,
      api(async () => response({ error: { code } }, http)),
    );
    const saved = (await one<Post>(
      env,
      "SELECT * FROM posts WHERE id=?",
      p.id,
    ))!;
    assert.equal(saved.status, status);
    assert.equal(saved.attempts, 1);
    assert.ok(Date.parse(saved.next_attempt_at) > Date.now());
  }
});
test("stale approved revision cannot publish", async () => {
  const { env } = environment();
  await active(env);
  const p = await post(env);
  await run(
    env,
    "UPDATE posts SET text='Changed copy without a fresh approval from the owner.' WHERE id=?",
    p.id,
  );
  let calls = 0;
  await processPost(
    env,
    (await claim(env, p.id))!,
    api(async () => {
      calls++;
      return response({});
    }),
  );
  assert.equal(calls, 0);
  assert.equal(
    (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!.last_error,
    "stale_approval",
  );
});
test("expired publisher cannot save old container after an edit and reapproval", async () => {
  const { env } = environment();
  await active(env);
  const p = await post(env);
  const old = (await claim(env, p.id))!;
  const mocked = api(async (u) => {
    if (u.pathname.endsWith("threads_publishing_limit"))
      return response({
        data: [{ quota_usage: 0, config: { quota_total: 250 } }],
      });
    await run(
      env,
      "UPDATE posts SET text='Review the corners of a screenshot before it goes to the group chat.',lease_owner=NULL,lease_until=NULL,container_id=NULL,status='approved',approved_hash='new-revision' WHERE id=?",
      p.id,
    );
    return response({ id: "obsolete-container" });
  });
  await processPost(env, old, mocked);
  const saved = (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!;
  assert.equal(saved.container_id, null);
  assert.equal(saved.approved_hash, "new-revision");
  assert.equal(saved.status, "approved");
});
test("pause between media check and irreversible transition blocks publish", async () => {
  const { env } = environment();
  await active(env);
  const p = await post(env);
  await run(
    env,
    "UPDATE posts SET status='processing',container_id='container' WHERE id=?",
    p.id,
  );
  let publish = 0;
  const mocked = api(async (u) => {
    if (u.pathname.endsWith("/container")) {
      await run(
        env,
        "UPDATE settings SET value=json_set(value,'$.pause',json('true'))",
      );
      return response({ status: "FINISHED" });
    }
    publish++;
    return response({ id: "bad" });
  });
  await processPost(env, (await claim(env, p.id))!, mocked);
  assert.equal(publish, 0);
});
test("orphaned irreversible intents recover to ambiguity even with null lease", async () => {
  const { env } = environment();
  const p = await post(env);
  await run(
    env,
    "UPDATE posts SET status='publishing',lease_until=NULL,lease_owner=NULL WHERE id=?",
    p.id,
  );
  await tick(env);
  assert.equal(
    (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!.status,
    "ambiguous",
  );
});
test("failed durable publish save preserves lease until recovery", async () => {
  const { env } = environment();
  await active(env);
  const p = await post(env);
  await run(
    env,
    "UPDATE posts SET status='processing',container_id='container' WHERE id=?",
    p.id,
  );
  const claimed = (await claim(env, p.id))!;
  const original = env.DB.prepare.bind(env.DB);
  env.DB.prepare = ((sql: string) => {
    if (
      sql.includes("SET status='published'") ||
      sql.includes("SET status='ambiguous'")
    )
      throw Error("storage unavailable");
    return original(sql);
  }) as any;
  await assert.rejects(() =>
    processPost(
      env,
      claimed,
      api(async (u) =>
        u.pathname.endsWith("/container")
          ? response({ status: "FINISHED" })
          : response({ id: "remote" }),
      ),
    ),
  );
  env.DB.prepare = original;
  const saved = (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!;
  assert.equal(saved.status, "publishing");
  assert.equal(saved.lease_owner, claimed.lease_owner);
  assert.ok(saved.lease_until);
});
test("spacing defers directly to eligible time without exhausting retry allowance", async () => {
  const { env } = environment();
  await active(env);
  const previous = await post(env, {
    text: "A document screenshot can include an address in the corner. Take a quick look.",
  });
  const when = new Date(Date.now() - 60000).toISOString();
  await run(
    env,
    "UPDATE posts SET status='published',published_at=? WHERE id=?",
    when,
    previous.id,
  );
  const p = await post(env);
  let calls = 0;
  await processPost(
    env,
    (await claim(env, p.id))!,
    api(async () => {
      calls++;
      return response({});
    }),
  );
  const saved = (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!;
  assert.equal(saved.status, "approved");
  assert.equal(saved.attempts, 0);
  assert.equal(
    Date.parse(saved.next_attempt_at),
    Date.parse(when) + 45 * 60000,
  );
  assert.equal(calls, 0);
});
test("retention executes while emergency pause is active", async () => {
  const { env } = environment();
  const p = await post(env);
  await run(
    env,
    "INSERT INTO events VALUES('old','2000-01-01','test',NULL,'old')",
  );
  await run(
    env,
    "INSERT INTO replies(id,post_id,text,classification,observed_at) VALUES('old',?,'public comment','positive_feedback','2000-01-01')",
    p.id,
  );
  await tick(env);
  assert.equal(await one(env, "SELECT * FROM events WHERE id='old'"), null);
  assert.equal(await one(env, "SELECT * FROM replies WHERE id='old'"), null);
});
test("image publishing uses only signed HTTPS reviewed media with alt text", async () => {
  const { env } = environment();
  await active(env);
  const m = {
    key: "approved.png",
    sha256: "a".repeat(64),
    alt: "An educational photo privacy checklist",
    mime: "image/png",
    width: 1080,
    height: 1350,
    bytes: 1024,
    approved: true,
  };
  await run(
    env,
    "INSERT INTO media VALUES(?,?,?,?,?,?,?,1)",
    m.key,
    m.sha256,
    m.mime,
    m.bytes,
    m.width,
    m.height,
    m.alt,
  );
  const p = await post(env, { media_json: JSON.stringify([m]) });
  let imageURL = "";
  await processPost(
    env,
    (await claim(env, p.id))!,
    api(async (u, init) => {
      if (u.pathname.endsWith("threads_publishing_limit"))
        return response({
          data: [{ quota_usage: 0, config: { quota_total: 250 } }],
        });
      const b = new URLSearchParams(init.body as any);
      assert.equal(b.get("media_type"), "IMAGE");
      assert.equal(b.get("alt_text"), m.alt);
      imageURL = b.get("image_url")!;
      return response({ id: "image-container" });
    }),
  );
  assert.match(
    imageURL,
    /^https:\/\/growth.example\/delivery\/approved.png\?expires=\d+&sha=/,
  );
  assert.ok(new URL(imageURL).searchParams.get("sig"));
});
test("20-image carousel advances bounded child work and persists progress each tick", async () => {
  const { env } = environment();
  await active(env);
  const media = Array.from({ length: 20 }, (_, i) => ({
    key: `card-${i}.png`,
    sha256: i.toString(16).padStart(64, "a"),
    alt: `Reviewed educational privacy card ${i}`,
    mime: "image/png",
    width: 1080,
    height: 1350,
    bytes: 1000,
    approved: true,
  }));
  for (const m of media)
    await run(
      env,
      "INSERT INTO media VALUES(?,?,?,?,?,?,?,1)",
      m.key,
      m.sha256,
      m.mime,
      m.bytes,
      m.width,
      m.height,
      m.alt,
    );
  const p = await post(env, { media_json: JSON.stringify(media) });
  let created = 0,
    probes = 0,
    maxCalls = 0,
    calls = 0;
  const mocked = api(async (u, init) => {
    calls++;
    if (u.pathname.endsWith("threads_publishing_limit"))
      return response({
        data: [{ quota_usage: 0, config: { quota_total: 250 } }],
      });
    if (u.pathname.endsWith("/threads")) {
      const b = new URLSearchParams(init.body as any);
      if (b.get("media_type") === "CAROUSEL") {
        assert.equal(b.get("children")!.split(",").length, 20);
        return response({ id: "parent" });
      }
      created++;
      return response({ id: "child" + created });
    }
    probes++;
    return response({ status: "FINISHED" });
  });
  for (let i = 0; i < 41; i++) {
    calls = 0;
    await processPost(env, (await claim(env, p.id))!, mocked);
    maxCalls = Math.max(maxCalls, calls);
  }
  const saved = (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!;
  assert.equal(created, 20);
  assert.equal(probes, 20);
  assert.equal(maxCalls, 2);
  assert.equal(saved.container_id, "parent");
  assert.equal(saved.status, "processing");
});
