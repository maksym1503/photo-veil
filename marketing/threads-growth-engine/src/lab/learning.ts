import { easternClock, localDay } from "../schedule";
import { parseMetric } from "../analytics";
import { Post } from "../types";
import { opening } from "../content";
export type Sample = Pick<
  Post,
  | "id"
  | "text"
  | "topic"
  | "category"
  | "hook_type"
  | "style"
  | "media_json"
  | "campaign_link"
  | "permalink"
  | "published_at"
  | "scheduled_at"
> & { window_hours: number; metrics_json: string; observed_at: string };
export function features(
  p: Pick<
    Sample,
    | "text"
    | "topic"
    | "category"
    | "style"
    | "hook_type"
    | "media_json"
    | "campaign_link"
    | "published_at"
    | "scheduled_at"
  >,
  clock = easternClock(new Date(p.published_at || p.scheduled_at)),
) {
  const t = p.text,
    media = JSON.parse(p.media_json),
    m = media[0];
  // Older batches used display labels or SDK feature names. Translate them only
  // for analysis, preserving the original posts, labels and approval hashes.
  const featuresByName: [RegExp, string][] = [
    [/watermark/i, "watermark"],
    [/metadata|exif|gps/i, "metadata"],
    [/license plate|\bplates?\b|car listing/i, "plates"],
    [/face|group photo|selfie|photobomb/i, "faces"],
    [/redact|rectangle|brush|cover|screenshot/i, "manual"],
    [/blur|pixelat/i, "blur"],
  ];
  const subject = p.topic.toLowerCase().replaceAll("_", " ");
  const feature =
    featuresByName.find(([r]) => r.test(t))?.[1] ??
    featuresByName.find(([r]) => r.test(subject))?.[1];
  const topics: [RegExp, string][] = [
    [/consent|group photo/, "etiquette"],
    [/plate|vehicle/, "cars"],
    [/screenshot/, "screenshots"],
    [/labels|manual redaction|documents/, "manual"],
    [/metadata/, "metadata"],
    [/travel/, "travel"],
    [/watermark/, "watermark"],
    [/face blur/, "faces"],
    [/workspaces/, "creators"],
  ];
  const topic =
    subject === "watermarks" && feature === "manual"
      ? "manual"
      : (topics.find(([r]) => r.test(subject))?.[1] ?? p.topic);
  return {
    topic,
    hook:
      p.hook_type === "humor"
        ? "punchline"
        : p.hook_type === "checklist"
          ? "practical tip"
          : p.hook_type || opening(t),
    length: t.length < 90 ? "short" : t.length < 180 ? "medium" : "long",
    tone: p.style || "unclassified",
    humor:
      p.category === "humor" || /dry|witty|funny/i.test(p.style)
        ? "tagged"
        : "untagged",
    media: m?.mime === "video/mp4" ? "video" : m ? "image" : "text",
    feature: feature || "other",
    comparison:
      /before.{0,12}after|original.{0,12}edit/i.test(
        t + " " + (m?.alt || ""),
      ) || /-(before|blur)\.jpg$/.test(m?.key || "")
        ? "before/after"
        : "other",
    hour: Math.floor(clock.minuteOfDay / 60) + " ET",
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][
      new Date(clock.day + "T12:00Z").getUTCDay()
    ],
    promotion:
      p.category === "product" ||
      p.campaign_link ||
      /\b(?:veil|vail|download)\b/i.test(t)
        ? "promotional"
        : "organic",
    question: t.includes("?") ? "question" : "statement",
    cta: /\b(download|try|tap|share|tell us|check out|install|save this)\b/i.test(
      t,
    )
      ? "possible CTA"
      : "none",
    link: /https?:\/\//i.test(t) ? "link" : "none",
  };
}
export function read(s: Sample) {
  const m = JSON.parse(s.metrics_json),
    age = (Date.parse(s.observed_at) - Date.parse(s.published_at!)) / 3600000;
  if (
    !Number.isFinite(age) ||
    age < s.window_hours ||
    age >= s.window_hours + 24 ||
    !["views", "likes", "replies", "reposts", "quotes"].every(
      (k) => Number.isSafeInteger(m[k]) && m[k] >= 0,
    ) ||
    !m.views
  )
    return null;
  return {
    id: s.id,
    text: s.text,
    url: s.permalink,
    day: localDay(new Date(s.published_at!)),
    views: Number(m.views),
    actions: Number(m.likes + m.replies + m.reposts + m.quotes),
    tags: features(s),
  };
}
export type Observation = NonNullable<ReturnType<typeof read>>;
function totals(items: { views: number; actions: number }[]) {
  const views = items.reduce((s, p) => s + p.views, 0),
    actions = items.reduce((s, p) => s + p.actions, 0);
  return {
    views,
    actions,
    n: items.length,
    score: views ? actions / views : null,
  };
}
export function analyze(samples: Sample[], hours: number) {
  const pool = samples.filter((s) => s.window_hours === hours);
  const data = pool.map(read).filter((x): x is Observation => x !== null);
  const overall = totals(data),
    prior = (overall.actions + 1) / (overall.views + 50);
  // Empirical shrinkage towards the window baseline. Actions can exceed impressions.
  const ranked = data
    .map((p) => ({ ...p, score: (p.actions + 25 * prior) / (p.views + 25) }))
    .sort((a, b) => b.score - a.score);
  const buckets = new Map<string, typeof ranked>();
  for (const p of ranked)
    for (const [d, v] of Object.entries(p.tags)) {
      const key = JSON.stringify([d, v]);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(p);
    }
  const groups = Array.from(buckets, ([key, posts]) => {
    const [dimension, value] = JSON.parse(key) as [string, string],
      sum = totals(posts);
    return {
      dimension,
      value,
      ...sum,
      score: (sum.actions + 50 * prior) / (sum.views + 50),
      evidence:
        hours === 24
          ? "Provisional"
          : sum.n < 5 || sum.views < 100
            ? "Sparse observation"
            : "Descriptive association",
    };
  }).sort((a, b) => b.score - a.score);
  const days = [...new Set(ranked.map((p) => p.day))].sort();
  const series = days.map((day) => ({
    day,
    ...totals(ranked.filter((p) => p.day === day)),
  }));
  const k = Math.min(3, Math.floor(ranked.length / 2)),
    distinct = overall.actions > 0 && ranked[0]?.score !== ranked.at(-1)?.score;
  return {
    hours,
    ...overall,
    views: overall.n ? overall.views : null,
    actions: overall.n ? overall.actions : null,
    excluded: pool.length - data.length,
    groups,
    series,
    best: distinct ? ranked.slice(0, k) : [],
    worst: k && distinct ? ranked.slice(-k).reverse() : [],
  };
}
export function family(key: string) {
  return key.replace(/^(visual-first|lab)\//, "").split(/[-.]/)[0];
}
export function intelligence(
  samples: Sample[],
  recent: Pick<Post, "text" | "media_json" | "hook_type">[],
  account: { observed_at: string; metrics_json: string }[],
) {
  const early = analyze(samples, 24),
    mature = analyze(samples, 72);
  const fatigue: string[] = [],
    hypotheses: string[] = [];
  const last = recent.slice(0, 15);
  for (const [label, keys, limit] of [
    [
      "Scene",
      last.flatMap((p) =>
        JSON.parse(p.media_json).map((m: any) => family(m.key)),
      ),
      3,
    ],
    [
      "Asset",
      last.flatMap((p) => JSON.parse(p.media_json).map((m: any) => m.key)),
      2,
    ],
    ["Opening", last.map((p) => opening(p.text)), 2],
    ["Hook", last.map((p) => p.hook_type), 6],
  ] as [string, string[], number][]) {
    for (const key of new Set(keys)) {
      const n = keys.filter((k) => k === key).length;
      if (key && n >= limit)
        fatigue.push(
          label +
            " “" +
            key +
            "” used " +
            n +
            " times in the last " +
            last.length +
            " posts. Rotate it.",
        );
    }
  }
  for (const d of ["hook", "media", "topic", "length", "hour"]) {
    const g = mature.groups.filter((x) => x.dimension === d && x.n >= 2);
    if (g.length > 1 && g[0].actions > 0 && g[0].score > g.at(-1)!.score)
      hypotheses.push(
        "Test " +
          g[0].value +
          " against " +
          g.at(-1)!.value +
          " for " +
          d +
          " (" +
          g[0].n +
          " vs " +
          g.at(-1)!.n +
          " posts). Exposure and topic may differ.",
      );
  }
  if (!hypotheses.length)
    hypotheses.push(
      "Pair a dry joke with a practical tip in comparable slots. The current sample cannot distinguish formats.",
    );
  const followers = account
    .map((a) => ({
      at: a.observed_at,
      value: parseMetric(JSON.parse(a.metrics_json).followers_count),
    }))
    .filter((a) => a.value !== null)
    .reverse();
  const latest = account[0],
    links = latest
      ? JSON.parse(latest.metrics_json).clicks?.data?.[0]?.link_total_values
      : [];
  const clicks = (links || [])
    .filter(
      (p: any) =>
        /^https:\/\/apps\.apple\.com\/.*id6822230720(?:[/?]|$)/.test(
          p.link_url,
        ) &&
        Number.isSafeInteger(p.value) &&
        p.value >= 0,
    )
    .map((p: any) => ({
      url: p.link_url,
      value: p.value,
      at: latest.observed_at,
    }));
  return { early, mature, hypotheses, fatigue, followers, clicks };
}
// A regularized linear model of the post-level residual, fit only on mature observations.
// Refit from bounded history so edits to source metrics are reflected and reruns don't compound.
export function train(samples: Sample[]) {
  const data = samples
    .filter((s) => s.window_hours === 72)
    .map(read)
    .filter((x): x is Observation => !!x);
  const { views, actions } = totals(data),
    prior = (actions + 1) / (views + 50),
    w = new Map<string, number>();
  const keys = (tags: ReturnType<typeof features>) =>
    Object.entries(tags).map(([k, v]) => k + "=" + v);
  const predict = (tags: ReturnType<typeof features>) =>
    keys(tags).reduce((s, k) => s + (w.get(k) || 0), 0);
  const training = data.map((p) => ({ ...p, keys: keys(p.tags) }));
  for (let epoch = 0; epoch < 16; epoch++) {
    const gradient = new Map<string, number>();
    for (const p of training) {
      const y =
        Math.min(0.5, (p.actions + 25 * prior) / (p.views + 25)) - prior;
      const error = y - p.keys.reduce((s, k) => s + (w.get(k) || 0), 0);
      for (const k of p.keys) gradient.set(k, (gradient.get(k) || 0) + error);
    }
    for (const [k, g] of gradient)
      w.set(
        k,
        (w.get(k) || 0) + (g - 8 * (w.get(k) || 0)) / (14 * data.length + 8),
      );
  }
  return {
    predict,
    weights: [...w].sort((a, b) => b[1] - a[1]),
    n: data.length,
    // Use the same smoothed observations to choose between nearby hours and
    // formats. These are exploratory signals, never declarations of a winner.
    groups: analyze(samples, 72).groups,
  };
}
