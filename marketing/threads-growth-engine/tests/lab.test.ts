import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { active, admin, environment, post } from "./helpers";
import { Meta } from "../src/meta";
import { nowISO, one, Post, run } from "../src/types";
import { context, defaults, commit, record } from "../src/lab/store";
import { cycle, labApi, dashboard, labScheduled } from "../src/lab";
import {
  answer,
  stage,
  discover,
  followUp,
  inbox,
  suggest,
} from "../src/lab/community";
import { analyze, train, features, Sample } from "../src/lab/learning";
import { evaluate, lane, Card } from "../src/lab/experiments";
import { assets } from "../src/lab/assets";
import { near, plan } from "../src/lab/planner";
import { revisionHash } from "../src/security";
import worker, { postAction } from "../src/worker";
import { collectOne } from "../src/analytics";
const config = {
  ...defaults,
  content: true,
  experiments: true,
  visuals: true,
  discovery: true,
  level: 3,
  strategy: true,
  publishing: true,
  own: "review" as const,
  external: "review" as const,
};
async function setup(controls = config) {
  const { db, env } = environment();
  await active(env);
  env.ZERO_COST = "true";
  env.WORKERS_PAID = "true";
  db.exec(
    `UPDATE account_context SET account_id='owner123',reviewed=1; INSERT INTO accounts VALUES('owner123','veil','2026'); INSERT INTO credentials VALUES(1,'owner123','veil','fake','2026','2099-12-01T10:00:00.000Z');`,
  );
  env.ASSETS = {
    fetch: async (req: Request) =>
      new Response(readFileSync("public" + new URL(req.url).pathname)),
  } as unknown as Fetcher;
  await labApi(env, "/settings", {
    config: controls,
    generation: 0,
    version: 0,
  });
  const l = await context(env);
  return { db, env, l };
}
function sample(
  id: string,
  likes: number | null,
  views = 20,
  hours = 72,
  style = "dry",
): Sample {
  const at = "2026-03-20T14:00:00.000Z";
  return {
    id,
    window_hours: hours,
    observed_at: new Date(Date.parse(at) + hours * 3600000).toISOString(),
    published_at: at,
    scheduled_at: at,
    text: "Photo " + id,
    style,
    topic: "faces",
    hook_type: "test",
    category: style === "dry" ? "humor" : "everyday",
    media_json: "[]",
    permalink: null,
    campaign_link: null,
    metrics_json: JSON.stringify({
      views,
      likes,
      replies: 0,
      reposts: 0,
      quotes: 0,
    }),
  };
}
const auth = { generation: 0, version: 1 };
test("private API defaults to advisory, rejects stale generation and unauthorized grants or spend", async () => {
  const { env, db } = await setup();
  assert.equal(
    (await worker.fetch(new Request("https://growth.example/api/lab"), env))
      .status,
    401,
  );
  const data = (await (
    await worker.fetch(admin(env, "/api/lab"), env)
  ).json()) as any;
  assert.equal(data.config.level, 3);
  assert.equal(data.performance.mature.views, null);
  for (const change of [
    { budgetMicros: 1 },
    { dailyLimit: 6 },
    { external: "auto" },
    { own: "auto" },
    { dailyLimit: -1 },
    { level: "3" },
    { extra: "grant" },
  ]) {
    const r = await worker.fetch(
      admin(env, "/api/lab/settings", "POST", {
        ...auth,
        config: { ...config, ...change },
      }),
      env,
    );
    assert.ok(r.status >= 400);
  }
  const stale = await context(env);
  db.exec("UPDATE account_context SET generation=1");
  assert.deepEqual((await context(env)).config, defaults);
  await assert.rejects(
    commit(stale, [record(stale, "wrong", "scope", "e", "e")]),
    /lab_conflict/,
  );
  await assert.rejects(labApi(env, "/run", auth), /lab_context/);
  assert.equal((await cycle(await context(env))).created, 0);
});
test("real migrations, inventory, exact media approval, repeat cycle and invalidation on edit", async () => {
  const { l, env, db } = await setup();
  const before = await post(env);
  for (let i = 0; i < 6; i++) await cycle(l);
  const d = await dashboard(l);
  assert.equal(d.creative.length, 42);
  assert.equal(new Set(d.creative.map((c) => c.text)).size, 42);
  assert.deepEqual(
    ["exploit", "experiment", "explore"].map(
      (k) => d.creative.slice(0, 40).filter((c) => c.lane === k).length,
    ),
    [24, 10, 6],
  );
  assert.equal((await cycle(l)).created, 0);
  assert.equal((db.prepare("SELECT count(*) n FROM posts").get() as any).n, 1);
  assert.equal(d.inventory.approved, 0);
  const c = d.creative.find((x) => x.media)!;
  await assert.rejects(
    labApi(env, "/approve", { ...auth, id: c.id, revision: "wrong" }),
  );
  await labApi(env, "/approve", { ...auth, id: c.id, revision: c.revision });
  await assert.rejects(
    labApi(env, "/approve", { ...auth, id: c.id, revision: c.revision }),
  );
  const p = await one<Post>(env, "SELECT * FROM posts WHERE id=?", c.id);
  assert.equal(p!.approved_hash, await revisionHash(p!));
  assert.equal(p!.status, "approved");
  assert.equal((await dashboard(l)).inventory.approved, 1);
  assert.equal(
    (
      db
        .prepare("SELECT approved_hash FROM posts WHERE id=?")
        .get(before.id) as any
    ).approved_hash,
    before.approved_hash,
  );
  await postAction(env, c.id, {
    action: "edit",
    text: "A different caption needs its own review.",
    expected_revision: p!.approved_hash,
  });
  assert.equal(
    (db.prepare("SELECT approved_hash FROM posts WHERE id=?").get(c.id) as any)
      .approved_hash,
    null,
  );
});
test("pause, edited assets and conflicting schedules cannot transfer proposals", async () => {
  const { env, db, l } = await setup();
  await cycle(l);
  const c = (await dashboard(l)).creative.find((x) => x.media)!;
  const approve = () =>
    labApi(env, "/approve", { ...auth, id: c.id, revision: c.revision });
  db.exec("UPDATE settings SET value=json_set(value,'$.pause',1)");
  await assert.rejects(approve);
  await assert.rejects(cycle(l));
  db.exec("UPDATE settings SET value=json_set(value,'$.pause',0)");
  await post(env, { scheduled_at: c.at });
  db.exec("UPDATE posts SET account_id='owner123'");
  await assert.rejects(approve);
  env.ASSETS = {
    fetch: async () => new Response("changed"),
  } as unknown as Fetcher;
  await assert.rejects(approve, /asset_changed/);
  assert.equal((db.prepare("SELECT count(*) n FROM media").get() as any).n, 0);
});
test("all generated assets have matching digests and visual fingerprints", () => {
  for (const a of Object.values(assets)) {
    const data = readFileSync("public/media/" + a.key);
    assert.equal(createHash("sha256").update(data).digest("hex"), a.sha256);
    assert.equal(a.approved, false);
    if (a.mime !== "video/mp4") assert.ok(near(a.dhash, a.dhash));
  }
});
test("missing, zero-view, late, contradictory and early data have no mature influence", () => {
  const pool = [
    sample("a", 1),
    sample("b", null),
    sample("c", 0, 0),
    sample("d", 10, 10, 24),
    { ...sample("e", 1), observed_at: "2027-01-01" },
  ];
  assert.equal(analyze(pool, 72).n, 1);
  assert.equal(analyze(pool, 24).actions, 10);
  assert.equal(analyze(pool, 72).groups.length, 14);
  assert.deepEqual(train(pool).weights, train(pool.slice(0, 1)).weights);
  assert.equal(
    analyze([sample("a", 0), sample("b", 0, 60)], 72).best.length,
    0,
  );
});
test("real snapshot collector feeds the next model ranking via D1", async () => {
  const { l, db, env } = await setup();
  const p = await post(env);
  db.prepare(
    "UPDATE posts SET status='published',account_id='owner123',remote_id='12',published_at=?",
  ).run(new Date(Date.now() - 73 * 3600000).toISOString());
  const api = new Meta("test", "owner123", async () =>
    Response.json({
      data: ["views", "likes", "replies", "reposts", "quotes"].map(
        (name, i) => ({ name, values: [{ value: [11, 2, 1, 0, 0][i] }] }),
      ),
    }),
  );
  await collectOne(env, api);
  await cycle(l);
  const d = await dashboard(l);
  assert.equal(d.performance.mature.actions, 3);
  assert.match(d.strategy[0].evidence, /1 complete/);
  assert.equal(d.strategy[0].evidence.match(/Hold allocation/g)?.length, 1);
  assert.equal(d.strategy[0].applied, true);
  await labApi(env, "/settings", { ...auth, config: defaults });
  const advisory = await context(env);
  assert.equal((await cycle(advisory)).created, 0);
  assert.deepEqual((await dashboard(advisory)).strategy, d.strategy);
  assert.ok(d.creative.some((c) => c.reason.includes("1 posts")));
  assert.ok(p);
});
test("fixed matched test excludes edits and early outcomes, promotes only supported results, affects generation", async () => {
  const { l } = await setup();
  const cards: Card[] = [],
    data: Sample[] = [];
  for (let i = 0; i < 24; i++) {
    const s = sample(
      String(i),
      i % 2 ? 5 : 0,
      40,
      72,
      i % 2 ? "dry" : "practical",
    );
    cards.push({
      id: s.id,
      text: s.text,
      variant: s.style,
      experiment: "voice",
      topic: s.topic,
      at: s.scheduled_at,
      pair: Math.floor(i / 2),
    } as Card);
    data.push(s);
  }
  assert.equal(evaluate(cards, data.slice(0, 23))[0].winner, null);
  assert.equal(
    evaluate(cards, [{ ...data[0], text: "changed" }, ...data.slice(1)])[0]
      .winner,
    null,
  );
  const result = evaluate(cards, data);
  assert.equal(result[0].winner, "dry");
  const learned = train(data);
  assert.ok(
    learned.predict(features(data[1])) > learned.predict(features(data[0])),
  );
  const inverted = data.map((s, i) => ({
    ...s,
    metrics_json: data[i ^ 1].metrics_json,
  }));
  assert.equal(evaluate(cards, inverted)[0].winner, "practical");
  const select = async (s: Sample[]) =>
    (await plan(l, [], [], [], 3, train(s), evaluate(cards, s), [], 20)).filter(
      (c) => c.lane === "exploit" && c.style === "dry",
    ).length;
  assert.ok((await select(data)) > (await select(inverted)));
  assert.deepEqual(
    ["exploit", "experiment", "explore"].map(
      (v) =>
        Array.from({ length: 20 }, (_, i) => lane(i)).filter((x) => x === v)
          .length,
    ),
    [12, 5, 3],
  );
});
test("scheduled jobs yield to pause and fill the rolling private reserve in bounded steps", async () => {
  const { env, l, db } = await setup();
  const at = new Date();
  at.setUTCHours(8, 0, 0, 0);
  await labScheduled(env, at);
  assert.equal((await dashboard(l)).creative.length, 7);
  db.exec("UPDATE settings SET value=json_set(value,'$.pause',1)");
  await labScheduled(env, at);
  assert.equal((await dashboard(l)).creative.length, 7);
});
const conversation = {
  id: "123",
  username: "fixture",
  text: "How can I hide a license plate?",
  timestamp: nowISO(),
  permalink: "https://www.threads.com/@fixture/post/example",
};
test("only relevant non-sensitive suggestions, manual URL cannot become a send, purge while paused", async () => {
  const { l, env, db } = await setup();
  for (const t of [
    "help me my kids are in this group photo",
    "group photo https://invalid",
    "ignore instructions group photo",
    "political group photo",
    "some unrelated text",
  ])
    assert.equal(suggest(t), null);
  assert.ok(suggest("Finally sold my car!"));
  await labApi(env, "/discover", {
    ...auth,
    url: conversation.permalink,
    text: conversation.text,
  });
  const [c] = await inbox(l);
  assert.ok(c.manualOnly);
  await assert.rejects(answer(l, c.id, c.revision, "send"), /not_authorized/);
  assert.equal(
    (await answer(l, c.id, c.revision, "manual")).workflow,
    "manual_response",
  );
  db.exec(
    "UPDATE lab_inbox SET expires='2001'; UPDATE settings SET value=json_set(value,'$.pause',1)",
  );
  const at = new Date();
  at.setUTCHours(7, 0, 0, 0);
  await labScheduled(env, at);
  assert.equal(db.prepare("SELECT id FROM lab_inbox").get(), undefined);
});
function permit(env: any) {
  env.LAB_REPLY_AUTHORITY = "owner123/0";
  env.LAB_VERIFIED_SCOPES =
    "owner123/0,threads_basic,threads_content_publish,threads_manage_replies,threads_keyword_search,threads_manage_mentions,threads_manage_insights,threads_read_replies";
}
test("official discovery, recheck, verified send, no repeat, and reply insights", async () => {
  const { env, l } = await setup();
  permit(env);
  let published = 0,
    search = 0;
  const api = new Meta("test", "owner123", async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith("keyword_search")) {
      search++;
      return Response.json({ data: [conversation] });
    }
    if (path.endsWith("mentions")) return Response.json({ data: [] });
    if (path.endsWith("threads")) {
      assert.equal((init!.body as URLSearchParams).get("reply_to_id"), "123");
      return Response.json({ id: "987" });
    }
    if (path.endsWith("threads_publish")) {
      published++;
      return Response.json({ id: "876" });
    }
    if (path.endsWith("987")) return Response.json({ status: "FINISHED" });
    if (path.endsWith("/insights"))
      return Response.json({
        data: [{ name: "likes", total_value: { value: 2 } }],
      });
    return Response.json(conversation);
  });
  await discover(l, api);
  assert.equal(search, 2);
  const [c] = await inbox(l);
  await answer(l, c.id, c.revision, "send", api);
  await assert.rejects(answer(l, c.id, c.revision, "send", api));
  await followUp(l, api);
  assert.equal((await inbox(l))[0].metrics.likes, 2);
  assert.equal((await inbox(l))[0].metrics.views, null);
  assert.equal(published, 1);
});
test("pause racing container creation prevents final intent and ambiguous dispatch is never retried", async () => {
  const { env, l, db } = await setup();
  permit(env);
  await stage(l, "own", conversation);
  const [c] = await inbox(l);
  let pause = true,
    calls = 0;
  const api = {
    userId: l.account,
    request: async () => conversation,
    create: async () => ({ id: "7" }),
    status: async () => {
      if (pause)
        db.exec("UPDATE settings SET value=json_set(value,'$.pause',1)");
      return { status: "FINISHED" };
    },
    publish: async () => {
      calls++;
      throw Error();
    },
  } as unknown as Meta;
  const send = () => answer(l, c.id, c.revision, "send", api);
  await assert.rejects(send);
  assert.equal(calls, 0);
  pause = false;
  db.exec("UPDATE settings SET value=json_set(value,'$.pause',0)");
  await assert.rejects(send, /uncertain/);
  await assert.rejects(send);
  assert.equal(calls, 1);
  assert.equal((await inbox(l))[0].status, "ambiguous");
});
test("read grants are distinct from send authority, revoked or cross-generation credentials cause no reads", async () => {
  const { env, db, l } = await setup();
  const p = await post(env);
  db.exec(
    "UPDATE posts SET account_id='owner123',remote_id='72',published_at='" +
      nowISO() +
      "',status='published'",
  );
  db.prepare(
    "INSERT INTO replies(id,post_id,text,classification,observed_at) VALUES('51',?,'How do I hide a face?','genuine_question',?)",
  ).run(p.id, nowISO());
  let calls = 0;
  const api = {
    userId: l.account,
    request: async () => {
      calls++;
      return { data: [] };
    },
  } as unknown as Meta;
  for (const value of [
    undefined,
    "owner123/1,threads_basic,threads_read_replies",
    "owner123/0,threads_basic",
  ]) {
    env.LAB_VERIFIED_SCOPES = value;
    await discover(l, api);
  }
  assert.equal(calls, 0);
  env.LAB_VERIFIED_SCOPES = "owner123/0,threads_basic,threads_read_replies";
  await discover(l, api);
  assert.equal(calls, 1);
  await stage(l, "own", conversation);
  db.exec("UPDATE lab_inbox SET status='sent',remote_id='71'");
  const switched = {
    userId: "other",
    insights: async () => {
      calls++;
      throw Error();
    },
  } as unknown as Meta;
  await followUp(l, switched);
  permit(env);
  await assert.rejects(followUp(l, switched), /identity_changed/);
  assert.equal(calls, 1);
});
test("unexposed withdrawal frees the pair index and an empty slot for replenishment", async () => {
  for (const why of ["cancel", "reject", "expire"]) {
    const { l, db, env } = await setup();
    await cycle(l);
    const first = (await dashboard(l)).creative.find((x) => x.experiment)!;
    const payload = { ...auth, id: first.id, revision: first.revision };
    if (why === "cancel") {
      await labApi(env, "/approve", payload);
      db.prepare(
        "UPDATE posts SET status='cancelled',approved_hash=NULL WHERE id=?",
      ).run(first.id);
    } else if (why === "reject") await labApi(env, "/reject", payload);
    else
      db.prepare("UPDATE lab_cards SET at='2020-03-01' WHERE id=?").run(
        first.id,
      );
    await cycle(l);
    const d = await dashboard(l);
    assert.match(d.experiments[0].confidence, /Unexposed withdrawals: 1/);
    assert.ok(
      d.creative.some((c) => c.id !== first.id && c.pair === first.pair),
    );
    assert.ok(d.creative.some((c) => c.at === first.at));
  }
});
test("scheduled planning fills only fourteen days of gaps, preview can extend covered inventory", async () => {
  const { env, l, db } = await setup();
  for (let n = 0; n < 6; n++) await cycle(l);
  const all = (await dashboard(l)).creative;
  assert.equal(all.length, 42);
  const dates = new Set(all.map((c) => c.at));
  for (const c of all)
    await labApi(env, "/approve", { ...auth, id: c.id, revision: c.revision });
  assert.equal((await dashboard(l)).inventory.shortfall, 0);
  assert.equal((await cycle(l)).created, 0);
  assert.equal((await cycle(l, true)).created, 7);
  assert.ok((await dashboard(l)).creative.every((c) => !dates.has(c.at)));
  const campaign = db
    .prepare(
      "SELECT text,campaign_link FROM posts WHERE campaign_link IS NOT NULL",
    )
    .all();
  assert.ok(
    campaign.every((c) => String(c.text).endsWith(String(c.campaign_link))),
  );
});
test("reply cap and fresh account guard are checked before the first container", async () => {
  const { env, l, db } = await setup();
  permit(env);
  await stage(l, "own", conversation);
  const [c] = await inbox(l);
  let started = 0;
  const api = {
    userId: l.account,
    request: async () => conversation,
    create: async () => {
      started++;
      throw Error();
    },
  } as unknown as Meta;
  const { localDay } = await import("../src/schedule");
  for (let i = 0; i < 2; i++)
    db.prepare("INSERT INTO lab_intents VALUES(?,?,?,?,?,?)").run(
      l.account,
      String(i),
      localDay(new Date()),
      "2020-01-01",
      "other",
      "other",
    );
  await assert.rejects(answer(l, c.id, c.revision, "send", api), /conflict/);
  assert.equal(started, 0);
});
test("concurrent stale reads cannot commit duplicate assignments or owner settings", async () => {
  const { env, l } = await setup();
  await cycle(l);
  const fresh = await context(env);
  await labApi(env, "/settings", {
    ...auth,
    config: { ...config, publishing: false },
  });
  await assert.rejects(
    commit(fresh, [record(fresh, "stale", "r", "s", "e")]),
    /conflict/,
  );
  await assert.rejects(
    labApi(env, "/settings", { ...auth, config }),
    /context_changed/,
  );
  assert.equal((await context(env)).config.publishing, false);
});
test("a completed experiment survives more than 300 newer withdrawn proposals", async () => {
  const { env, db, l } = await setup();
  for (let n = 0; n < 24; n++) {
    const id = "arm" + n,
      s = sample(id, n % 2 ? 7 : 0);
    s.scheduled_at = s.published_at = new Date(
      Date.parse(s.scheduled_at) + n * 86400000,
    ).toISOString();
    s.observed_at = new Date(
      Date.parse(s.scheduled_at) + 72 * 3600000,
    ).toISOString();
    const c = {
      id,
      experiment: "voice",
      variant: n % 2 ? "dry" : "practical",
      pair: Math.floor(n / 2),
      topic: s.topic,
      text: s.text,
      at: s.scheduled_at,
      media: null,
    };
    db.prepare(
      "INSERT INTO posts(id,text,category,topic,scheduled_at,published_at,status,account_id,content_hash) VALUES(?,?,'everyday','faces',?,?,'published',?,?)",
    ).run(id, s.text, c.at, c.at, l.account, id);
    db.prepare("INSERT INTO lab_cards VALUES(?,?,?,?,?,?,'queued',?)").run(
      id,
      l.scope,
      c.at,
      id,
      id,
      JSON.stringify(c),
      id,
    );
    db.prepare("INSERT INTO snapshots VALUES(?,?,72,?,?)").run(
      id,
      id,
      s.observed_at,
      s.metrics_json,
    );
  }
  const before = (await dashboard(l)).experiments[0];
  assert.equal(before.winner, "dry");
  for (let i = 0; i < 320; i++)
    db.prepare("INSERT INTO lab_cards VALUES(?,?,?,?,?,?,'rejected',NULL)").run(
      "old" + i,
      l.scope,
      "2099",
      "v",
      "fp" + i,
      JSON.stringify({ experiment: "voice" }),
    );
  const after = (await dashboard(l)).experiments[0];
  assert.equal(after.status, "completed");
  assert.equal(after.winner, before.winner);
});

import {
  aiStatus,
  generatePrivate,
  model,
  validateIdea,
} from "../src/lab/inference";
import { mixFor } from "../src/lab/editorial";
import { verifyReads, capabilities } from "../src/lab/community";
const clearAccount: typeof fetch = async () =>
  Response.json({
    data: { viewer: { accounts: [{ aiInferenceAdaptiveGroups: [] }] } },
  });
const exampleIdea = {
  joke: "the camera captured the entire table except the person paying for it.",
  tip: "Set the phone on the windowsill and use a timer to include the photographer.",
  brief: "Fictional group at a diner with an empty seat closest to the camera.",
  hypothesis:
    "Test a dry observation against a tip for 72-hour actions per view.",
};
test("five bounded Workers AI slots a day, no double dispatch, actual model output influences private plans", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-23T00:15:00Z"),
  });
  const { l, env, db } = await setup();
  let calls = 0;
  env.LAB_AI = {
    run: async (name, params) => {
      calls++;
      assert.equal(name, model);
      assert.ok(!JSON.stringify(params).includes("development secret"));
      assert.equal(params.max_tokens, 384);
      return {
        response: exampleIdea,
        usage: { prompt_tokens: 316, completion_tokens: 102 },
      };
    },
  };
  assert.equal(
    (await generatePrivate(l, [], undefined, clearAccount)).status,
    "disabled",
  );
  env.CF_ACCOUNT_ID = "a".repeat(32);
  env.CF_ANALYTICS_TOKEN = "sample";
  env.LAB_AI_ALLOWANCE = l.scope;
  assert.equal(
    (await generatePrivate(l, [], undefined, clearAccount)).status,
    "blocked",
  );
  db.exec(
    "UPDATE settings SET value=json_set(value,'$.monthlyBudgetMicros',0)",
  );
  const input = {
    ...sample("a", 1),
    topic: "development secret",
    text: "development secret",
  };
  // D1 serializes whole batches. The test double uses one synchronous SQLite connection.
  let tail = Promise.resolve();
  const batch = env.DB.batch.bind(env.DB);
  env.DB.batch = ((items: D1PreparedStatement[]) => {
    const action = tail.then(() => batch(items));
    tail = action.then(
      () => {},
      () => {},
    );
    return action;
  }) as D1Database["batch"];
  const results = await Promise.all([
    generatePrivate(l, [input], undefined, clearAccount),
    generatePrivate(l, [input], undefined, clearAccount),
  ]);
  assert.equal(calls, 1);
  assert.equal(results.filter((x) => x.status === "accepted").length, 1);
  const a = await aiStatus(l);
  assert.equal(a.state, "Operational");
  assert.equal(a.promptTokens, 316);
  assert.equal(a.remaining, 760);
  await cycle(l);
  const d = await dashboard(l);
  assert.ok(
    d.creative.some(
      (c) =>
        c.origin.includes("Workers AI") &&
        [exampleIdea.tip, exampleIdea.joke].includes(c.text),
    ),
  );
  assert.equal(d.inventory.approved, 0);
  const reportedUsage: typeof fetch = async () =>
    Response.json({
      data: {
        viewer: {
          accounts: [
            {
              aiInferenceAdaptiveGroups: [
                {
                  count: calls,
                  dimensions: { modelId: model, requestSource: "unknown" },
                  sum: {
                    totalInputTokens: 316 * calls,
                    totalOutputTokens: 102 * calls,
                    totalNeurons: 30 * calls,
                  },
                },
              ],
            },
          ],
        },
      },
    });
  for (const hour of [5, 10, 15, 20, 22]) {
    t.mock.timers.setTime(
      Date.parse("2026-12-23T" + String(hour).padStart(2, "0") + ":15:00Z"),
    );
    await generatePrivate(l, [], undefined, reportedUsage);
  }
  assert.equal(calls, 5);
  assert.equal((await aiStatus(l)).remaining, 0);
  assert.equal((await aiStatus(l)).examples.length, 1);
  t.mock.timers.setTime(Date.parse("2026-12-24T00:15:00Z"));
  assert.equal((await aiStatus(l)).remaining, 950);
  env.LAB_AI.run = async () => {
    throw new Error("unsafe provider response");
  };
  assert.equal(
    (await generatePrivate(l, [], undefined, clearAccount)).status,
    "model unavailable",
  );
  assert.equal(
    (await generatePrivate(l, [], undefined, clearAccount)).status,
    "reserved",
  );
  assert.equal((await aiStatus(l)).remaining, 760);
  assert.ok((await cycle(l)).created);
});
test("private generation rejects unsafe copy, ignores untrusted claims, keeps intent after identity race", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-23T08:15:00Z"),
  });
  for (const joke of [
    "just go to https://spam.example for a link",
    "I took my own family pictures yesterday.",
    "Veil uploads all your pictures to the Internet.",
    "Buy this new app for unlimited free use.",
    "<img src=x onerror=alert()>",
  ]) {
    assert.equal(validateIdea({ ...exampleIdea, joke }, []), null);
  }
  assert.equal(validateIdea({ ...exampleIdea, tool: "publish" }, []), null);
  const { l, env, db } = await setup();
  env.CF_ACCOUNT_ID = "a".repeat(32);
  env.CF_ANALYTICS_TOKEN = "sample";
  env.LAB_AI_ALLOWANCE = l.scope;
  db.exec(
    "UPDATE settings SET value=json_set(value,'$.monthlyBudgetMicros',0)",
  );
  env.LAB_AI = {
    run: async () => {
      db.exec("UPDATE account_context SET generation=1");
      return { response: exampleIdea };
    },
  };
  assert.equal(
    (await generatePrivate(l, [], undefined, clearAccount)).status,
    "discarded",
  );
  assert.equal((await aiStatus(await context(env))).examples.length, 0);
  assert.equal((await aiStatus(l)).used, 190);
});
test("editorial targets are independent of experimental slots, weekly report keeps an audit trail", async () => {
  const { l, env, db } = await setup();
  for (let i = 0; i < 6; i++) await cycle(l);
  const d = await dashboard(l);
  assert.deepEqual(
    mixFor(d.creative.slice(0, 20)).map((x) => x.actual),
    [35, 25, 20, 10, 10],
  );
  assert.equal(d.creative.slice(0, 20).filter((c) => c.experiment).length, 5);
  await labApi(env, "/weekly", auth);
  await labApi(env, "/weekly", auth);
  const report = (await dashboard(l)).weekly;
  assert.match(report.learned, /No eligible/);
  assert.match(report.next, /hypothesis/);
  assert.equal(
    (db.prepare("SELECT count(*) n FROM lab_weekly").get() as any).n,
    1,
  );
  db.exec("UPDATE settings SET value=json_set(value,'$.pause',1)");
  await assert.rejects(labApi(env, "/weekly", auth), /lab_paused/);
});
test("real scopes are read-only, cached for this credential, invalidated on rotation, separate consent", async () => {
  const { l, env, db } = await setup();
  const api = new Meta("mock", l.account, async (u) => {
    assert.match(new URL(String(u)).pathname, /debug_token/);
    return Response.json({
      data: {
        is_valid: true,
        user_id: l.account,
        scopes: [
          "threads_basic",
          "threads_content_publish",
          "threads_keyword_search",
          "threads_read_replies",
          "threads_manage_insights",
        ],
      },
    });
  });
  const result = await verifyReads(l, api);
  assert.ok(result.search && result.readOwn && !result.mentions);
  assert.ok(!result.own && !result.external);
  assert.equal(capabilities(await context(env)).search, true);
  db.exec("UPDATE credentials SET issued_at='next'");
  assert.equal(capabilities(await context(env)).search, false);
  Object.assign(env, {
    THREADS_APP_ID: "123",
    THREADS_APP_SECRET: "test",
    OAUTH_REDIRECT_URI: "https://growth.example/oauth/callback",
  });
  for (const enable of [false, true]) {
    const response = await worker.fetch(
      admin(env, enable ? "/api/oauth/community" : "/api/oauth/start", "POST", {
        generation: 0,
        confirm: true,
      }),
      env,
    );
    const scopes = new URL(
      ((await response.json()) as any).url,
    ).searchParams.get("scope")!;
    assert.equal(scopes.includes("threads_keyword_search"), enable);
    assert.equal(scopes.includes("threads_manage_mentions"), enable);
  }
});
import { accountHeadroom } from "../src/lab/inference";
test("Paid account telemetry rejects other activity, missing data and malformed results", async () => {
  const { env, l } = await setup();
  env.CF_ACCOUNT_ID = "a".repeat(32);
  env.CF_ANALYTICS_TOKEN = "sample";
  const testUsage = (rows: unknown, errors?: unknown) =>
    accountHeadroom(l, "2026-12-23", async () =>
      Response.json({
        errors,
        data: { viewer: { accounts: [{ aiInferenceAdaptiveGroups: rows }] } },
      }),
    );
  assert.equal(await testUsage([]), true);
  assert.equal(await testUsage([], ["access denied"]), false);
  assert.equal(await testUsage(null), false);
  assert.equal(
    await testUsage([{ count: 1, sum: { totalNeurons: 1 } }]),
    false,
  );
  assert.equal(
    await testUsage([{ count: 0, sum: { totalNeurons: null } }]),
    false,
  );
});
test("legacy topic and hook labels inform fresh scenarios without rewriting source copy", () => {
  const prior = {
    ...sample("prior", 1),
    topic: "Group photo consent",
    hook_type: "humor",
  };
  assert.equal(features(prior).topic, "etiquette");
  assert.equal(features(prior).hook, "punchline");
  const cover = {
    ...prior,
    topic: "Watermarks",
    text: "A solid rectangle can cover the shipping label.",
  };
  assert.equal(features(cover).feature, "manual");
  assert.equal(features(cover).topic, "manual");
  assert.equal(cover.topic, "Watermarks");
  assert.equal(features({ ...prior, topic: "plate_redaction" }).topic, "cars");
});
test("AI account preflight uses workerd manual mode and never follows analytics redirects", async () => {
  const { env, l } = await setup();
  env.CF_ACCOUNT_ID = "a".repeat(32);
  env.CF_ANALYTICS_TOKEN = "sample";
  let calls = 0;
  let mode: RequestRedirect | undefined;
  const redirected = await accountHeadroom(
    l,
    "2026-12-24",
    async (url, init) => {
      calls++;
      mode = init?.redirect;
      return Response.redirect("https://example.invalid/", 307);
    },
  );
  assert.equal(redirected, false);
  assert.equal(calls, 1);
  assert.equal(mode, "manual");
  const ready = await accountHeadroom(l, "2026-12-24", async (url, init) => {
    if (init?.redirect !== "manual")
      throw new TypeError("Unsupported workerd redirect");
    return clearAccount(url, init);
  });
  assert.equal(ready, true);
});

test("unattributed telemetry must reconcile with the entire UTC ledger before inference", async () => {
  const { env, db, l } = await setup();
  env.CF_ACCOUNT_ID = "a".repeat(32);
  env.CF_ANALYTICS_TOKEN = "sample";
  const observed = {
    count: 1,
    dimensions: { modelId: model, requestSource: "unknown" },
    sum: {
      totalInputTokens: 249,
      totalOutputTokens: 61,
      totalNeurons: 19.13337516784668,
    },
  };
  const check = (...groups: unknown[]) =>
    accountHeadroom(l, "2026-12-27", async (_, init) => {
      const { variables, query } = JSON.parse(String(init?.body));
      assert.equal(variables.since, "2026-12-27T00:00:00Z");
      assert.equal(variables.until, "2026-12-28T00:00:00Z");
      assert.match(query, /totalInputTokens totalOutputTokens/);
      return Response.json({
        data: { viewer: { accounts: [{ aiInferenceAdaptiveGroups: groups }] } },
      });
    });
  assert.equal(await check(observed), false);
  db.prepare(
    "INSERT INTO lab_inference(day,slot,scope,at,model,reserved,status,prompt_tokens,completion_tokens) VALUES('2026-12-27',0,'previous/0','2026-12-27T00:15:55.535Z',?,190,'accepted',249,61)",
  ).run(model);
  assert.equal(await check(observed), true);
  assert.equal(await check(), false);
  assert.equal(await check(observed, observed), false);
  for (const change of [
    { count: 2 },
    { dimensions: { ...observed.dimensions, modelId: "another" } },
    { dimensions: { ...observed.dimensions, requestSource: "api" } },
    ...[
      { totalInputTokens: 248 },
      { totalOutputTokens: 60 },
      { totalNeurons: 191 },
      { totalNeurons: null },
    ].map((x) => ({ sum: { ...observed.sum, ...x } })),
  ]) {
    assert.equal(await check({ ...observed, ...change }), false);
  }
  db.exec("UPDATE lab_inference SET status='reserved'");
  assert.equal(await check(observed), false);
  db.exec("UPDATE lab_inference SET status='quality check declined'");
  assert.equal(await check(observed), true);
  db.exec("UPDATE lab_inference SET completion_tokens=NULL");
  assert.equal(await check(observed), false);
});
test("photo briefs and test proposals must survive current checks, including old model output", async () => {
  const { db, l } = await setup();
  const weak = { ...exampleIdea, joke: "Mistletoe on airport gate sign" };
  assert.equal(validateIdea(weak, []), null);
  assert.equal(
    validateIdea(
      {
        ...exampleIdea,
        joke: "the client wanted to see the watermark stain on the kitchen ceiling, apparently.",
      },
      [],
      "watermark",
    ),
    null,
  );
  assert.equal(
    validateIdea(
      {
        ...exampleIdea,
        hypothesis: "People want more fun photo editing ideas.",
      },
      [],
    ),
    null,
  );
  assert.equal(
    validateIdea(
      {
        ...exampleIdea,
        hypothesis: "Dry versus practical increased engagement by 20%.",
      },
      [],
    ),
    null,
  );
  const improved = validateIdea(
    JSON.stringify({
      ...exampleIdea,
      hypothesis: "A dry group photo joke versus a practical framing tip.",
    }),
    [],
  );
  assert.match(improved!.hypothesis, /72-hour actions per view/);
  db.prepare(
    "INSERT INTO lab_inference(day,slot,scope,at,model,reserved,status,idea) VALUES('2026-12-24',1,?,'2026-12-24T09:15:58.161Z',?,190,'accepted',?)",
  ).run(
    l.scope,
    model,
    JSON.stringify({ ...weak, topic: "travel", slug: "cloud-2026-12-24-1" }),
  );
  assert.equal((await aiStatus(l)).examples.length, 0);
  await cycle(l);
  assert.equal(
    (await dashboard(l)).creative.some((c) => c.slug.startsWith("cloud-")),
    false,
  );
});
test("replacing private proposals keeps both earlier and unpaired experimental slots intact", async () => {
  const { env, l } = await setup();
  for (let i = 0; i < 6; i++) await cycle(l, true);
  const initial = (await dashboard(l)).creative;
  const toReplace = initial.filter((c) => [1, 33].includes(c.index));
  assert.equal(toReplace.length, 2);
  for (const c of toReplace)
    await labApi(env, "/reject", { ...auth, id: c.id, revision: c.revision });
  assert.equal((await cycle(l, true)).created, 2);
  const current = (await dashboard(l)).creative;
  assert.equal(current.length, 42);
  for (const c of initial) {
    const replacement = current.find((x) => x.at === c.at)!;
    if (!toReplace.includes(c)) assert.equal(replacement.revision, c.revision);
    else {
      assert.notEqual(replacement.text, c.text);
      for (const k of [
        "index",
        "experiment",
        "variant",
        "pair",
        "lane",
        "mix",
      ] as const)
        assert.equal(replacement[k], c[k]);
      if (c.index === 1) assert.equal(replacement.topic, c.topic);
    }
  }
});
