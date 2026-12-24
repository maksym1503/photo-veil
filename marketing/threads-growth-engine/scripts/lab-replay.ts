// GET-only production audit. Replay public account posts and aggregate observations
// into an isolated SQLite workspace. Never fetch, persist or replay credentials or replies.
import fs from "node:fs";
import { environment } from "../tests/helpers";
import { context, defaults } from "../src/lab/store";
import { labApi, cycle, dashboard } from "../src/lab";
import { localDay } from "../src/schedule";
const origin = "https://vail-threads-growth-review.veil-38f.workers.dev";
const token = fs
  .readFileSync(".dev.vars", "utf8")
  .match(/^ADMIN_TOKEN=(.+)$/m)?.[1];
if (!token) throw Error("Existing admin credential required");
async function get(path: string) {
  const response = await fetch(origin + path, {
    headers: { Authorization: "Bearer " + token },
    redirect: "error",
  });
  if (!response.ok) throw Error("Dashboard status " + response.status);
  return (await response.json()) as any;
}
const s = await get("/api/state");
if (
  !/^\d+$/.test(s.accountContext.account_id) ||
  s.connection?.username !== "privacy.app24" ||
  !s.accountContext.reviewed
)
  throw Error("Unexpected account");
const { env, db } = environment();
env.ZERO_COST = "true";
env.EXPECTED_THREADS_USER_ID = s.accountContext.account_id;
const statements: string[] = [];
function insert(table: string, row: Record<string, unknown>) {
  const keys = Object.keys(row).filter((k) => /^[a-z_0-9]+$/.test(k));
  const sql =
    "INSERT INTO " +
    table +
    " (" +
    keys.join(",") +
    ") VALUES(" +
    keys
      .map((k) =>
        row[k] === null
          ? "NULL"
          : typeof row[k] === "number"
            ? row[k]
            : "'" + String(row[k]).replaceAll("'", "''") + "'",
      )
      .join(",") +
    ");";
  statements.push(sql);
  db.exec(sql);
}
const init = `UPDATE account_context SET account_id='${s.accountContext.account_id}',reviewed=1; UPDATE settings SET value=json_set(value,'$.dailyVolume',3,'$.linkTarget',1,'$.monthlyBudgetMicros',0,'$.pause',json('false'));`;
db.exec(init);
const posts = [...s.posts];
let next = s.postPagination.nextOffset;
while (next !== null && posts.length < 300) {
  const page = await get(
    "/api/posts/page?offset=" +
      next +
      "&generation=" +
      s.accountContext.generation,
  );
  posts.push(...page.posts);
  next = page.nextOffset;
}
for (const p of posts)
  if (["approved", "published"].includes(p.status)) {
    const {
      id,
      text,
      topic,
      category,
      account_id,
      style,
      scheduled_at,
      hook_type,
      media_json,
      campaign_link,
      content_hash,
      approved_hash,
      published_at,
      status,
      permalink,
    } = p;
    insert("posts", {
      id,
      text,
      topic,
      category,
      account_id,
      style,
      scheduled_at,
      hook_type,
      media_json,
      campaign_link,
      content_hash,
      approved_hash,
      published_at,
      status,
      permalink,
    });
  }
for (const x of s.snapshots)
  if (posts.some((p) => p.id === x.post_id && p.status === "published"))
    insert("snapshots", x);
for (const x of s.account) insert("account_snapshots", x);
if (process.argv.includes("--local-fixture")) {
  fs.mkdirSync(".wrangler/lab-preview", { recursive: true });
  fs.writeFileSync(
    ".wrangler/lab-preview/demo.sql",
    init + "\n" + statements.join("\n"),
    { mode: 0o600 },
  );
}
// A second independent workspace uses the *same* observations and scheduling
// inputs. Compare candidate text at the same slots without modifying source data.
const control = environment();
control.env.ZERO_COST = "true";
control.env.EXPECTED_THREADS_USER_ID = env.EXPECTED_THREADS_USER_ID;
control.db.exec(init + "\n" + statements.join("\n"));
async function simulate(env: typeof control.env, strategy: boolean) {
  await labApi(env, "/settings", {
    generation: 0,
    version: 0,
    config: {
      ...defaults,
      level: 3,
      content: true,
      experiments: true,
      visuals: true,
      strategy,
    },
  });
  const l = await context(env);
  for (let i = 0; i < 6; i++) if (!(await cycle(l, true)).more) break;
  return dashboard(l);
}
const baseline = await simulate(control.env, false);
const d = await simulate(env, true);
const comparable = d.creative.filter(
  (c, i) => c.at === baseline.creative[i]?.at,
);
const changed = comparable.filter(
  (c) => c.text !== baseline.creative.find((b) => b.at === c.at)?.text,
);
console.log(
  JSON.stringify(
    {
      at: new Date(),
      mode: s.health.mode,
      totals: s.postTotals,
      inventory: d.inventory,
      signals: d.performance.hypotheses,
      fatigue: d.performance.fatigue,
      windows: [d.performance.early, d.performance.mature].map((w) => ({
        hours: w.hours,
        posts: w.n,
        excluded: w.excluded,
        views: w.views,
        actions: w.actions,
        media: w.groups.filter((g) => g.dimension === "media"),
      })),
      strategy: d.strategy,
      comparison: {
        sameTimeSlots: comparable.length,
        changedChoices: changed.length,
        changedRanked: changed.filter((c) => c.lane === "exploit").length,
        interpretation:
          "Private ranking sensitivity only. No inference about improvement in engagement.",
      },
      proposed: d.creative.length,
      mix: d.mix,
      demos: d.creative
        .filter((c) => c.mix === "Product demo")
        .map((c) => c.slug),
      clips: d.creative.filter((c) => c.media?.mime === "video/mp4").length,
      visual: d.creative.filter((c) => c.media).length,
      allocation: d.creative.reduce((a: Record<string, number>, c) => {
        a[c.lane] = (a[c.lane] || 0) + 1;
        return a;
      }, {}),
      samples: d.creative
        .slice(0, 6)
        .map((c) => [c.lane, c.text, c.media?.key, localDay(new Date(c.at))]),
    },
    null,
    2,
  ),
);
