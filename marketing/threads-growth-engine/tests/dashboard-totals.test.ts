import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import worker from "../src/worker";
import { environment, admin } from "./helpers";

// Run the actual screen functions, stopping before browser event registration/startup.
function dashboard(state: any) {
  const source = readFileSync(
    new URL("../public/app.js", import.meta.url),
    "utf8",
  );
  const end = source.indexOf('$("#connect").addEventListener');
  assert.ok(end > 0);
  const context = vm.createContext({
    TextEncoder,
    Intl,
    Date,
    URL,
    location: { hash: "#overview" },
  });
  vm.runInContext(source.slice(0, end), context);
  context.input = state;
  vm.runInContext('state=input;token="synthetic-test";', context);
  return {
    overview: () => vm.runInContext("overview()", context) as string,
    analytics: () => vm.runInContext("analytics()", context) as string,
  };
}
function stats(html: string) {
  return Object.fromEntries(
    [
      ...html.matchAll(
        /<div class="stat-label">([^<]+)<span>.*?<div class="stat-value">([^<]*)<\/div>/g,
      ),
    ].map((m) => [m[1], m[2]]),
  );
}
function payload(extra: any = {}) {
  return {
    posts: Array.from({ length: 15 }, (_, i) => ({
      id: `synthetic-${i}`,
      status: "draft",
      text: "Synthetic draft",
      category: "everyday",
      scheduled_at: "2027-01-03T16:00:00Z",
      media_json: "[]",
    })),
    connection: { username: "synthetic" },
    settings: { pause: true },
    snapshots: [],
    reports: [],
    acquisition: [],
    account: [],
    postPagination: { nextOffset: 120, capped: true },
    ...extra,
  };
}

test("dashboard uses authoritative status totals even when loaded page has zero published or approved rows", () => {
  const screens = dashboard(
    payload({
      postTotals: { published: 1, approved: 84, processing: 2, draft: 205 },
    }),
  );
  assert.deepEqual(stats(screens.overview()), {
    "Published posts": "1",
    "Queued posts": "86",
    "Drafts to review": "205",
    Followers: "—",
  });
  assert.equal(stats(screens.analytics()).Published, "1");
  assert.equal(stats(screens.analytics())["Verified downloads"], "—");
});

test("legacy or invalid totals fall back to explicitly loaded counts without claiming unavailable measurements are zero", () => {
  for (const postTotals of [
    undefined,
    null,
    { published: -1 },
    { published: NaN },
  ]) {
    const screens = dashboard(payload({ postTotals }));
    assert.equal(stats(screens.overview())["Published posts (loaded)"], "0");
    assert.equal(stats(screens.overview())["Drafts to review (loaded)"], "15");
    assert.equal(stats(screens.analytics())["Published (loaded)"], "0");
    assert.equal(stats(screens.analytics())["Verified downloads"], "—");
  }
});

test("connected account without mature post measurements sees pending observations, not a connection instruction", () => {
  const screens = dashboard(payload({ postTotals: { published: 1 } }));
  const overview = screens.overview(),
    analytics = screens.analytics();
  assert.match(
    overview,
    /No 24-hour or 72-hour post observations collected yet/,
  );
  assert.doesNotMatch(overview, /Connect Threads|No account metric snapshots/);
  assert.match(analytics, /Recorded post observations/);
  assert.match(analytics, /No comparable view observations yet/);
  assert.match(analytics, /No unsuppressed download evidence supplied/);
  assert.equal(stats(analytics).Snapshots, "0"); // Actual count of observations, not a zero view measurement.
});

test("measured zero downloads remains distinct from absent or suppressed download evidence", () => {
  const row = {
    metric: "downloads",
    value: 0,
    suppressed: 0,
    start_date: "2026-12-01",
    end_date: "2026-12-03",
    source: "synthetic authorized export",
    campaign: "synthetic",
    reported_at: "2026-12-04T00:00:00Z",
  };
  assert.equal(
    stats(dashboard(payload({ acquisition: [row] })).analytics())[
      "Verified downloads"
    ],
    "0",
  );
  assert.equal(
    stats(
      dashboard(
        payload({ acquisition: [{ ...row, suppressed: 1 }] }),
      ).analytics(),
    )["Verified downloads"],
    "—",
  );
});

test("actual state API totals span more than120 rows and isolate active plus unassigned posts", async () => {
  const { env, db } = environment();
  env.ZERO_COST = "true";
  db.exec(
    "UPDATE account_context SET account_id='synthetic-current',generation=7,reviewed=1",
  );
  const insert = db.prepare(
    "INSERT INTO posts(id,text,category,topic,scheduled_at,content_hash,account_id,status,published_at) VALUES(?,?,?,?,?,?,?,?,?)",
  );
  for (let i = 0; i < 126; i++) {
    const status = i < 2 ? "published" : i < 86 ? "approved" : "draft";
    insert.run(
      `synthetic-current-${i}`,
      `Synthetic fixture ${i}`,
      "everyday",
      "synthetic",
      i < 86 ? "2026-12-06T16:00:00Z" : "2027-01-03T16:00:00Z",
      `synthetic-hash-${i}`,
      "synthetic-current",
      status,
      i === 0
        ? "2026-12-05T04:00:00Z"
        : i === 1
          ? "2026-12-04T04:00:00Z"
          : null,
    );
  }
  for (let i = 0; i < 5; i++)
    insert.run(
      `synthetic-unassigned-${i}`,
      "Synthetic unassigned",
      "everyday",
      "synthetic",
      "2027-01-03T16:00:00Z",
      `synthetic-unassigned-hash-${i}`,
      null,
      "draft",
      null,
    );
  for (let i = 0; i < 10; i++)
    insert.run(
      `synthetic-foreign-${i}`,
      "Synthetic foreign",
      "everyday",
      "synthetic",
      "2027-01-03T16:00:00Z",
      `synthetic-foreign-hash-${i}`,
      "synthetic-other",
      "published",
      "2026-12-05T04:00:00Z",
    );
  const response = await worker.fetch(admin(env, "/api/state"), env);
  assert.equal(response.status, 200);
  const state = (await response.json()) as any;
  assert.equal(state.posts.length, 15);
  assert.ok(state.posts.every((p: any) => p.status === "draft"));
  assert.equal(state.postPagination.nextOffset, 15);
  assert.equal(state.postTotals.published, 2);
  assert.equal(state.postTotals.approved, 84);
  assert.equal(state.postTotals.draft, 45);
  assert.equal(
    Object.values(state.postTotals).reduce(
      (sum: number, n) => sum + Number(n),
      0,
    ),
    131,
  );
});
