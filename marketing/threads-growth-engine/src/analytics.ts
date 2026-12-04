import { activeAccount, zeroCost } from "./accounts";
import {
  Env,
  Post,
  CATEGORIES,
  rows,
  one,
  run,
  settings,
  nowISO,
  uuid,
  event,
} from "./types";
import { Meta } from "./meta";
import { classifyReply } from "./content";
let weekdayFormatter: Intl.DateTimeFormat | undefined;
const getWeekdayFormatter = () =>
  (weekdayFormatter ??= new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "long",
  }));
let hourFormatter: Intl.DateTimeFormat | undefined;
const getHourFormatter = () =>
  (hourFormatter ??= new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
  }));
export const METRICS = [
  "views",
  "likes",
  "replies",
  "reposts",
  "quotes",
  "shares",
];
export function parseMetric(data: any): number | null {
  const v =
    data?.data?.[0]?.values?.[0]?.value ?? data?.data?.[0]?.total_value?.value;
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
}
export function performance(m: Record<string, number | null>, prior = 0.03) {
  if (
    ["views", "likes", "replies", "reposts", "quotes"].some(
      (k) => typeof m[k] !== "number",
    )
  )
    return null;
  const actions =
    (m.likes || 0) +
    2 * (m.replies || 0) +
    3 * (m.reposts || 0) +
    3 * (m.quotes || 0);
  return Math.min(0.3, (actions + 500 * prior) / (m.views! + 500));
}
export function learn(
  samples: { category: string; metrics: Record<string, number | null> }[],
  current: Record<string, number>,
) {
  const groups = CATEGORIES.map((category) => {
    const values = samples
      .filter((s) => s.category === category)
      .map((s) => performance(s.metrics))
      .filter((x): x is number => x !== null);
    return {
      category,
      n: values.length,
      score: values.length
        ? values.reduce((a, b) => a + b, 0) / values.length
        : null,
    };
  });
  if (samples.length < 40 || groups.some((g) => g.n < 8))
    return {
      mix: current,
      changed: false,
      explanation:
        "Hold current mix: require at least 40 mature 72-hour observations, including 8 per category. Continue exploration.",
      groups,
    };
  const mean = groups.reduce((a, g) => a + g.score!, 0) / groups.length;
  const raw = Object.fromEntries(
    groups.map((g) => [
      g.category,
      Math.max(
        0.1,
        Math.min(0.4, current[g.category] + (g.score! > mean ? 0.02 : -0.02)),
      ),
    ]),
  );
  const sum = Object.values(raw).reduce((a, b) => a + b, 0);
  const mix = Object.fromEntries(
    Object.entries(raw).map(([k, v]) => [k, v / sum]),
  );
  return {
    mix,
    changed: true,
    explanation:
      "Weekly bounded allocation: average smoothed likes/replies/reposts/quotes engagement (all five base metrics required; shares excluded consistently) per impression at 72 hours; 500-impression prior, per-post cap 0.30; move about two percentage points, preserve exploration. Engagement is a proxy, not verified acquisition.",
    groups,
  };
}
export async function snapshotCandidate(env: Env, accountId: string | null) {
  return one<Post>(
    env,
    `SELECT p.* FROM posts p WHERE p.status='published' AND (
 (p.published_at<=? AND p.published_at>=? AND NOT EXISTS(SELECT 1 FROM snapshots s WHERE s.post_id=p.id AND s.window_hours=24)) OR
 (p.published_at<=? AND p.published_at>=? AND NOT EXISTS(SELECT 1 FROM snapshots s WHERE s.post_id=p.id AND s.window_hours=72))) AND p.account_id IS ? ORDER BY p.published_at LIMIT 1`,
    new Date(Date.now() - 24 * 3600000).toISOString(),
    new Date(Date.now() - 48 * 3600000).toISOString(),
    new Date(Date.now() - 72 * 3600000).toISOString(),
    new Date(Date.now() - 96 * 3600000).toISOString(),
    accountId,
  );
}
export async function collectOne(env: Env, api: Meta, candidate?: Post | null) {
  const p =
    candidate === undefined
      ? await snapshotCandidate(env, zeroCost(env) ? api.userId : null)
      : candidate;
  if (!p?.remote_id) return;
  if (zeroCost(env) && p.account_id !== api.userId)
    throw new Error("snapshot_account_mismatch");
  const age = (Date.now() - Date.parse(p.published_at!)) / 3600000,
    window = age >= 72 ? 72 : 24;
  const m: Record<string, number | null> = {};
  let metricObserved: Record<string, string> | undefined;
  if (zeroCost(env)) {
    const progress = await one<any>(
      env,
      "SELECT * FROM insight_progress WHERE post_id=? AND window_hours=?",
      p.id,
      window,
    );
    if (!progress) {
      try {
        const combined = await api.insights(p.remote_id, METRICS.join(","));
        for (const metric of METRICS)
          m[metric] = parseMetric({
            data: (combined.data || []).filter((x: any) => x.name === metric),
          });
      } catch (e) {
        if ((e as any).apiCode !== 100) throw e;
        await run(
          env,
          "INSERT OR IGNORE INTO insight_progress VALUES(?,?,'{}','{}',0)",
          p.id,
          window,
        );
        return;
      }
    } else {
      Object.assign(m, JSON.parse(progress.metrics_json));
      metricObserved = JSON.parse(progress.observed_json);
      const metric = METRICS[progress.next_metric];
      try {
        m[metric] = parseMetric(await api.insights(p.remote_id, metric));
      } catch (e) {
        if ((e as any).apiCode !== 100) throw e;
        m[metric] = null;
      }
      metricObserved![metric] = nowISO();
      if (progress.next_metric < METRICS.length - 1) {
        await run(
          env,
          "UPDATE insight_progress SET metrics_json=?,observed_json=?,next_metric=next_metric+1 WHERE post_id=? AND window_hours=? AND next_metric=?",
          JSON.stringify(m),
          JSON.stringify(metricObserved),
          p.id,
          window,
          progress.next_metric,
        );
        return;
      }
    }
  } else {
    for (const metric of METRICS) {
      try {
        m[metric] = parseMetric(await api.insights(p.remote_id, metric));
      } catch (e) {
        if ((e as any).apiCode === 100) {
          m[metric] = null;
          await event(env, "metric_unavailable", p.id, metric);
        } else throw e;
      }
    }
  }
  await run(
    env,
    "INSERT OR IGNORE INTO snapshots VALUES(?,?,?,?,?)",
    uuid(),
    p.id,
    window,
    nowISO(),
    JSON.stringify({
      ...m,
      age_hours: Math.round(age * 100) / 100,
      ...(metricObserved ? { metric_observed_at: metricObserved } : {}),
    }),
  );
  if (zeroCost(env))
    await run(
      env,
      "DELETE FROM insight_progress WHERE post_id=? AND window_hours=?",
      p.id,
      window,
    );
}
export async function collectReplies(env: Env, api: Meta) {
  const accountId = zeroCost(env) ? api.userId : null;
  const posts = await rows<Post>(
    env,
    "SELECT * FROM posts WHERE status='published' AND published_at>? AND account_id IS ? ORDER BY published_at DESC LIMIT 35",
    new Date(Date.now() - 7 * 86400000).toISOString(),
    accountId,
  );
  if (!posts.length) return;
  const p = posts[Math.floor(Date.now() / 600000) % posts.length];
  let after: string | undefined;
  for (let page = 0; page < (zeroCost(env) ? 1 : 3); page++) {
    const data = await api.replies(p.remote_id!, after);
    const inserts: D1PreparedStatement[] = [];
    for (const r of (data.data || []).slice(0, zeroCost(env) ? 20 : 300)) {
      if (typeof r.id !== "string") continue;
      inserts.push(
        env.DB.prepare(
          "INSERT INTO replies(id,post_id,text,username,classification,observed_at) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET observed_at=excluded.observed_at",
        ).bind(
          r.id,
          p.id,
          (r.text || "").slice(0, 4000),
          r.username || null,
          classifyReply(r.text || ""),
          nowISO(),
        ),
      );
    }
    if (inserts.length) await env.DB.batch(inserts);
    after = data.paging?.cursors?.after;
    if (!data.paging?.next || !after) break;
  }
}
export async function collectAccount(env: Env, api: Meta) {
  const accountId = zeroCost(env) ? api.userId : null;
  const last = await one<{ observed_at: string }>(
    env,
    "SELECT observed_at FROM account_snapshots WHERE account_id IS ? ORDER BY observed_at DESC LIMIT 1",
    accountId,
  );
  if (last && Date.parse(last.observed_at) > Date.now() - 86400000) return;
  const m: Record<string, unknown> = {};
  if (zeroCost(env)) {
    try {
      const combined = await api.account("followers_count,clicks");
      for (const metric of ["followers_count", "clicks"]) {
        const found = (combined.data || []).filter(
          (x: any) => x.name === metric,
        );
        m[metric] = found.length ? { data: found } : null;
      }
    } catch (e) {
      if ((e as any).apiCode !== 100) throw e;
      m.followers_count = null;
      m.clicks = null;
    }
  } else
    for (const metric of ["followers_count", "clicks"]) {
      try {
        m[metric] = await api.account(metric);
      } catch (e) {
        if ((e as any).apiCode === 100) m[metric] = null;
        else throw e;
      }
    }
  await run(
    env,
    "INSERT INTO account_snapshots(id,observed_at,metrics_json,account_id) VALUES(?,?,?,?)",
    uuid(),
    nowISO(),
    JSON.stringify(m),
    accountId,
  );
}
export async function weekly(env: Env) {
  const context = await activeAccount(env);
  const accountId = context.account_id;
  const last = await one<{ created_at: string }>(
    env,
    "SELECT created_at FROM reports WHERE account_id IS ? ORDER BY created_at DESC LIMIT 1",
    accountId,
  );
  if (last && Date.parse(last.created_at) > Date.now() - 7 * 86400000) return;
  const s = await settings(env),
    data = await rows<{
      post_id: string;
      category: string;
      topic: string;
      hook: string;
      hook_type: string;
      style: string;
      media_json: string;
      campaign_link: string | null;
      scheduled_at: string;
      text: string;
      metrics_json: string;
    }>(
      env,
      "SELECT s.post_id,p.category,p.topic,p.hook,p.hook_type,p.style,p.media_json,p.campaign_link,p.scheduled_at,p.text,s.metrics_json FROM snapshots s JOIN posts p ON p.id=s.post_id WHERE s.window_hours=72 AND s.observed_at>? AND p.account_id IS ?",
      new Date(Date.now() - 28 * 86400000).toISOString(),
      accountId,
    );
  const result = learn(
    data.map((p) => ({
      category: p.category,
      metrics: JSON.parse(p.metrics_json),
    })),
    s.mix,
  );
  if (result.changed && !zeroCost(env)) {
    s.mix = result.mix;
    await run(
      env,
      "UPDATE settings SET value=json_set(value,'$.mix',json(?)) WHERE id=1",
      JSON.stringify(s.mix),
    );
  }
  await run(
    env,
    "INSERT INTO strategy_history(id,at,mix_json,explanation,account_id) VALUES(?,?,?,?,?)",
    uuid(),
    nowISO(),
    JSON.stringify(result.mix),
    result.explanation,
    accountId,
  );
  const ranked = data
    .map((p) => ({ ...p, score: performance(JSON.parse(p.metrics_json)) }))
    .filter((p) => p.score !== null)
    .sort((a, b) => b.score! - a.score!);
  const dimensions: Record<
    string,
    Record<string, { n: number; sum: number }>
  > = {};
  for (const p of ranked) {
    const when = new Date(p.scheduled_at);
    for (const [dim, key] of Object.entries({
      topic: p.topic,
      category: p.category,
      style: p.style,
      hook: p.hook_type,
      media: p.media_json === "[]" ? "text" : "media",
      link: p.campaign_link ? "link" : "no link",
      weekday: getWeekdayFormatter().format(when),
      hour: getHourFormatter().format(when),
      length: String(Math.floor(p.text.length / 100) * 100),
    })) {
      dimensions[dim] ||= {};
      dimensions[dim][key] ||= { n: 0, sum: 0 };
      dimensions[dim][key].n++;
      dimensions[dim][key].sum += p.score!;
    }
  }
  const report = {
    period: "last 28 days; weekly update",
    maturePosts: data.length,
    winners: ranked.slice(0, 3),
    losers: ranked.slice(-3).reverse(),
    strategy: result,
    dimensions,
    experiments: [
      {
        hypothesis: "A practical scenario outperforms an abstract tip.",
        method:
          "Alternate matched topics across comparable slots, link and media conditions; require 8 mature posts per arm. Observational results may remain confounded.",
        status: "proposed",
      },
    ],
    recommendations: data.length
      ? "Review reply quality and attributable campaign data before increasing promotion."
      : "Collect mature observations before changing strategy.",
    acquisition:
      "Not inferred from engagement. Authorized Apple reports required.",
  };
  await run(
    env,
    "INSERT INTO reports(id,created_at,body_json,account_id) VALUES(?,?,?,?)",
    uuid(),
    nowISO(),
    JSON.stringify(report),
    accountId,
  );
  return report;
}
