import { test } from "node:test";
import assert from "node:assert/strict";
import { environment, post } from "./helpers";
import { Meta } from "../src/meta";
import { collectOne, collectReplies, weekly } from "../src/analytics";
import { one, rows, run } from "../src/types";
test("24/72-hour snapshots persist exactly once and keep unavailable metrics null", async () => {
  const { env } = environment();
  const p = await post(env);
  await run(
    env,
    "UPDATE posts SET status='published',remote_id='remote',published_at=? WHERE id=?",
    new Date(Date.now() - 24.2 * 3600000).toISOString(),
    p.id,
  );
  let calls = 0;
  const api = new Meta("mock", "owner", async (u: any) => {
    calls++;
    const metric = new URL(u).searchParams.get("metric");
    return new Response(
      JSON.stringify(
        metric === "shares"
          ? { error: { code: 100 } }
          : {
              data: [
                {
                  name: metric,
                  values: [{ value: metric === "views" ? 100 : 0 }],
                },
              ],
            },
      ),
      { status: metric === "shares" ? 400 : 200 },
    );
  });
  await collectOne(env, api);
  await collectOne(env, api);
  assert.equal(calls, 6);
  let snapshots = await rows<any>(env, "SELECT * FROM snapshots");
  assert.equal(snapshots.length, 1);
  const metrics = JSON.parse(snapshots[0].metrics_json);
  assert.equal(metrics.likes, 0);
  assert.equal(metrics.shares, null);
  assert.ok(metrics.age_hours >= 24);
  await run(
    env,
    "UPDATE posts SET published_at=? WHERE id=?",
    new Date(Date.now() - 72.1 * 3600000).toISOString(),
    p.id,
  );
  await collectOne(env, api);
  snapshots = await rows<any>(env, "SELECT * FROM snapshots");
  assert.equal(snapshots.length, 2);
  assert.equal(snapshots[1].window_hours, 72);
});
test("own-post reply retrieval follows bounded cursor and stores classification", async () => {
  const { env } = environment();
  const p = await post(env);
  await run(
    env,
    "UPDATE posts SET status='published',remote_id='own-post',published_at=? WHERE id=?",
    new Date().toISOString(),
    p.id,
  );
  let calls = 0;
  const api = new Meta("mock", "owner", async (u: any) => {
    const url = new URL(u);
    assert.match(url.pathname, /own-post\/replies$/);
    calls++;
    return new Response(
      JSON.stringify(
        calls === 1
          ? {
              data: [
                {
                  id: "question",
                  text: "Can it blur faces?",
                  username: "publicuser",
                },
              ],
              paging: {
                next: "not-followed-arbitrary-url",
                cursors: { after: "cursor2" },
              },
            }
          : {
              data: [
                {
                  id: "support",
                  text: "It is not working",
                  username: "another",
                },
              ],
            },
      ),
    );
  });
  await collectReplies(env, api);
  assert.equal(calls, 2);
  assert.equal(
    (await one<any>(env, "SELECT * FROM replies WHERE id='question'"))
      .classification,
    "genuine_question",
  );
  assert.equal(
    (await one<any>(env, "SELECT * FROM replies WHERE id='support'"))
      .classification,
    "technical_support",
  );
});
test("weekly empty report explains exploration and preserves current strategy", async () => {
  const { env } = environment();
  await weekly(env);
  const r = await one<any>(env, "SELECT * FROM reports");
  const body = JSON.parse(r.body_json);
  assert.equal(body.maturePosts, 0);
  assert.equal(body.strategy.changed, false);
  assert.equal(body.winners.length, 0);
  await weekly(env);
  assert.equal((await one<any>(env, "SELECT count(*) n FROM reports")).n, 1);
});
