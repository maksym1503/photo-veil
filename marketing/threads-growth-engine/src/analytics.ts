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
export async function collectOne(env: Env, api: Meta) {
  const p = await one<Post>(
    env,
    `SELECT p.* FROM posts p WHERE p.status='published' AND (
 (p.published_at<=? AND p.published_at>=? AND NOT EXISTS(SELECT 1 FROM snapshots s WHERE s.post_id=p.id AND s.window_hours=24)) OR
 (p.published_at<=? AND p.published_at>=? AND NOT EXISTS(SELECT 1 FROM snapshots s WHERE s.post_id=p.id AND s.window_hours=72))) ORDER BY p.published_at LIMIT 1`,
    new Date(Date.now() - 24 * 3600000).toISOString(),
    new Date(Date.now() - 48 * 3600000).toISOString(),
    new Date(Date.now() - 72 * 3600000).toISOString(),
    new Date(Date.now() - 96 * 3600000).toISOString(),
  );
  if (!p?.remote_id) return;
  const age = (Date.now() - Date.parse(p.published_at!)) / 3600000,
    window = age >= 72 ? 72 : 24;
  const m: Record<string, number | null> = {};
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
  await run(
    env,
    "INSERT OR IGNORE INTO snapshots VALUES(?,?,?,?,?)",
    uuid(),
    p.id,
    window,
    nowISO(),
    JSON.stringify({ ...m, age_hours: Math.round(age * 100) / 100 }),
  );
}
export async function collectReplies(env: Env, api: Meta) {
  const posts = await rows<Post>(
    env,
    "SELECT * FROM posts WHERE status='published' AND published_at>? ORDER BY published_at DESC LIMIT 100",
    new Date(Date.now() - 7 * 86400000).toISOString(),
  );
  if (!posts.length) return;
  const p = posts[Math.floor(Date.now() / 600000) % posts.length];
  let after: string | undefined;
  for (let page = 0; page < 3; page++) {
    const data = await api.replies(p.remote_id!, after);
    for (const r of data.data || []) {
      if (typeof r.id !== "string") continue;
      await run(
        env,
        "INSERT INTO replies(id,post_id,text,username,classification,observed_at) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET observed_at=excluded.observed_at",
        r.id,
        p.id,
        (r.text || "").slice(0, 4000),
        r.username || null,
        classifyReply(r.text || ""),
        nowISO(),
      );
    }
    after = data.paging?.cursors?.after;
    if (!data.paging?.next || !after) break;
  }
}
export async function collectAccount(env: Env, api: Meta) {
  const last = await one<{ observed_at: string }>(
    env,
    "SELECT observed_at FROM account_snapshots ORDER BY observed_at DESC LIMIT 1",
  );
  if (last && Date.parse(last.observed_at) > Date.now() - 86400000) return;
  const m: Record<string, unknown> = {};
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
    "INSERT INTO account_snapshots VALUES(?,?,?)",
    uuid(),
    nowISO(),
    JSON.stringify(m),
  );
}
export async function weekly(env: Env) {
  const last = await one<{ created_at: string }>(
    env,
    "SELECT created_at FROM reports ORDER BY created_at DESC LIMIT 1",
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
      "SELECT s.post_id,p.category,p.topic,p.hook,p.hook_type,p.style,p.media_json,p.campaign_link,p.scheduled_at,p.text,s.metrics_json FROM snapshots s JOIN posts p ON p.id=s.post_id WHERE s.window_hours=72 AND s.observed_at>?",
      new Date(Date.now() - 28 * 86400000).toISOString(),
    );
  const result = learn(
    data.map((p) => ({
      category: p.category,
      metrics: JSON.parse(p.metrics_json),
    })),
    s.mix,
  );
  if (result.changed) {
    s.mix = result.mix;
    await run(
      env,
      "UPDATE settings SET value=json_set(value,'$.mix',json(?)) WHERE id=1",
      JSON.stringify(s.mix),
    );
  }
  await run(
    env,
    "INSERT INTO strategy_history VALUES(?,?,?,?)",
    uuid(),
    nowISO(),
    JSON.stringify(result.mix),
    result.explanation,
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
      weekday: new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        weekday: "long",
      }).format(when),
      hour: new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        hour: "numeric",
      }).format(when),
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
    "INSERT INTO reports VALUES(?,?,?)",
    uuid(),
    nowISO(),
    JSON.stringify(report),
  );
  return report;
}
