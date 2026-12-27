import { Post, nowISO, uuid, Media, settings } from "../types";
import { quality, similarity, campaignLink } from "../content";
import { localDay, easternClock, localToUTC, nextDay } from "../schedule";
import { hash } from "../security";
import { scenes } from "./scenes";
import { assets } from "./assets";
import { features, train, family } from "./learning";
import { lane, Card, trials, evaluate } from "./experiments";
import { Lab, delegated } from "./store";
import { eligibleIdeas } from "./inference";
import { editorial, demos, odd, Mix } from "./editorial";

export function inventory(
  posts: Post[],
  volume: number,
  today = localDay(new Date()),
) {
  const approved = posts.filter(
    (p) =>
      ["approved", "processing"].includes(p.status) &&
      !!p.approved_hash &&
      p.scheduled_at > nowISO(),
  );
  const counts = new Map<string, number>();
  for (const p of approved) {
    const d = localDay(new Date(p.scheduled_at));
    counts.set(d, (counts.get(d) || 0) + 1);
  }
  let days = 0,
    shortfall = 0;
  for (let i = 1; i <= 60; i++) {
    const missing = Math.max(0, volume - (counts.get(nextDay(today, i)) || 0));
    if (i === days + 1 && !missing) days++;
    if (i <= 14) shortfall += missing;
  }
  return {
    approved: approved.length,
    days,
    visuals: approved.filter((p) => p.media_json !== "[]").length,
    target: 14 * volume,
    shortfall,
  };
}
export function near(a: string, b: string) {
  if (!a || !b) return false;
  let diff = 0;
  for (let i = 0; i < 64; i++) if (a[i] !== b[i] && ++diff > 4) return false;
  return true;
}
function questions(topic: string) {
  const prompts: Record<string, string> = {
    marketplace: "What would you crop out of a listing?",
    travel: "What made it into the vacation shot?",
    etiquette: "Who gets veto power on photo day?",
    cars: "What’s hiding in the car photos?",
    creators: "What did the client spot first?",
    manual: "What’s in the corner of the frame?",
    screenshots: "What’s above the screenshot?",
    photography: "How many takes did that need?",
    metadata: "What travels with the file?",
    watermark: "Which copy did the client get?",
    faces: "Who else made the photo?",
  };
  return prompts[topic] || "Who gets the final edit?";
}
export type Signal = {
  topic: string;
  source: string;
  at: string;
  idea: string;
  assessment: string;
};
export function seasonal(at: string): Signal {
  const [topic, idea] = [
    ["travel", "New Year trips"],
    ["etiquette", "Valentine’s dinner photos"],
    ["travel", "Spring break"],
    ["photography", "Spring blooms"],
    ["etiquette", "Graduation portraits"],
    ["creators", "Wedding season"],
    ["photography", "Fireworks"],
    ["travel", "Road trips"],
    ["screenshots", "Football score screenshots"],
    ["manual", "Porch decorations"],
    ["etiquette", "Thanksgiving group chats"],
    ["manual", "Holiday unboxings"],
  ][Number(localDay(new Date(at)).slice(5, 7)) - 1];
  return {
    topic,
    source: "US calendar hypothesis",
    at,
    idea: idea + " · " + scenes.find((s) => s[1] === topic)![2],
    assessment:
      "Current month. Familiar, low-risk scenario with a visual twist. Interest unmeasured.",
  };
}
const timeBucket = (date: string) =>
  Math.floor(easternClock(new Date(date)).minuteOfDay / 60);
function freeSlots(
  posts: Post[],
  plans: Card[],
  volume: number,
  horizon: number,
) {
  const busy = new Map<string, number[]>(),
    result: string[] = [];
  for (const at of [
    ...posts
      .filter((p) => !["missed", "cancelled", "failed"].includes(p.status))
      .map((p) => p.scheduled_at),
    ...plans.map((p) => p.at),
  ]) {
    const day = localDay(new Date(at));
    if (!busy.has(day)) busy.set(day, []);
    busy.get(day)!.push(Date.parse(at));
  }
  const today = localDay(new Date());
  for (let n = 1; n <= horizon && result.length < 42; n++) {
    const d = nextDay(today, n),
      taken = busy.get(d) || [];
    for (const hour of [10, 15, 20]) {
      if (taken.length >= volume) break;
      const at = localToUTC(d, hour, 15);
      if (taken.every((t) => Math.abs(t - Date.parse(at)) >= 90 * 60000)) {
        result.push(at);
        taken.push(Date.parse(at));
      }
    }
  }
  return result;
}
export async function plan(
  l: Lab,
  posts: Post[],
  active: Card[],
  history: Card[],
  volume: number,
  model: ReturnType<typeof train>,
  results: ReturnType<typeof evaluate>,
  signals: Signal[],
  limit = 7,
  horizon = 14,
  liveAssignments = history.filter((c) => c.experiment),
) {
  const config = l.config,
    applied = config.strategy && config.level === 3;
  if (!config.content || config.level < 2) return [];
  const cloud = await eligibleIdeas(l);
  const pictures = new Map(
    cloud.filter((x) => x.visual).map((x) => [x.slug, x.visual!]),
  );
  const adaptive = applied && delegated(l);
  const historyHooks = posts
    .filter((p) => p.status === "published")
    .slice(0, 15)
    .map((p) => p.hook_type);
  const bestHour = (hour: number) =>
    model.groups.find(
      (g) =>
        g.dimension === "hour" &&
        g.n >= 5 &&
        g.views >= 40 &&
        Math.abs(parseInt(g.value) - hour) <= 1,
    );
  const voice = results.find((t) => t.id === "voice")?.winner;
  const hookSignals = model.groups.filter(
    (g) =>
      g.dimension === "hook" &&
      g.n >= 5 &&
      g.views >= 40 &&
      ["punchline", "practical tip", "demonstration"].includes(g.value),
  );
  const lead =
    hookSignals.length > 1 &&
    hookSignals[0].score > hookSignals.at(-1)!.score + 0.005
      ? hookSignals[0]
      : undefined;
  const library = [
    ...scenes,
    ...cloud.map((x) => [x.slug, x.topic, x.joke, x.tip, x.brief] as const),
  ];
  const made: Card[] = [],
    pool = freeSlots(posts, active, volume, horizon);
  const texts = [...posts.map((p) => p.text), ...history.map((c) => c.text)];
  const used = new Set(texts.flatMap((t) => [t, ...t.split("\n")])),
    existing = [...liveAssignments],
    ideas = [...active];
  const known = new Map(Object.values(assets).map((m) => [m.key, m]));
  const recentMedia = [
    ...posts
      .filter((p) => p.status === "published")
      .slice(0, 24)
      .reverse()
      .flatMap((p) => JSON.parse(p.media_json) as Media[]),
    ...posts
      .filter((p) => p.status !== "published")
      .flatMap((p) => JSON.parse(p.media_json) as Media[]),
    ...active.flatMap((c) => (c.media ? [c.media] : [])),
  ];
  const usage = new Set(recentMedia.map((m) => m.sha256));
  const visuals = recentMedia
    .map((m) => known.get(m.key)?.dhash)
    .filter(Boolean) as string[];
  const allowLink = (await settings(l.env)).linkTarget > 0;
  const linkedDays = new Set([
    ...posts
      .filter((p) => p.campaign_link)
      .map((p) => localDay(new Date(p.scheduled_at))),
    ...active
      .filter((c) => c.text.includes("https://"))
      .map((c) => localDay(new Date(c.at))),
  ]);
  let nextIndex = Math.max(-1, ...history.map((p) => p.index)) + 1;
  for (const slot of pool) {
    let at = slot;
    if (made.length >= limit || (horizon > 14 && ideas.length >= 14 * volume))
      break;
    // A dismissed card can precede its surviving partner. Restore the original
    // slot and arm if still free, never overwrite a live or exposed assignment.
    const prior = history.find((c) => c.at === at);
    const index = prior?.index ?? nextIndex++;
    let clock = easternClock(new Date(at));
    let allocation = lane(index);
    if (allocation === "experiment" && !config.experiments)
      allocation = "exploit";
    const assigned = existing.filter((c) => c.experiment);
    const restore =
      prior?.experiment &&
      !assigned.some(
        (c) =>
          c.experiment === prior.experiment &&
          c.pair === prior.pair &&
          c.variant === prior.variant,
      )
        ? prior
        : undefined;
    const open = restore
      ? assigned.find(
          (c) => c.experiment === restore.experiment && c.pair === restore.pair,
        )
      : assigned.find(
          (c) =>
            timeBucket(c.at) === Math.floor(clock.minuteOfDay / 60) &&
            c.at < at &&
            !assigned.some(
              (b) =>
                b.experiment === c.experiment &&
                b.pair === c.pair &&
                b.variant !== c.variant,
            ),
        );
    const unusedPair = (trialId: string) =>
      Array.from({ length: 12 }, (_, i) => i).find(
        (i) => !assigned.some((c) => c.experiment === trialId && c.pair === i),
      );
    const trial =
      allocation === "experiment"
        ? trials.find((t) =>
            restore
              ? t.id === restore.experiment
              : open
                ? t.id === open.experiment
                : unusedPair(t.id) !== undefined,
          )
        : undefined;
    const pair = trial
      ? (restore?.pair ?? open?.pair ?? unusedPair(trial.id) ?? null)
      : null;
    if (!trial && allocation === "experiment") allocation = "exploit";
    const variant = trial
      ? (restore?.variant ??
        trial.variants[
          open ? Number(open.variant === trial.variants[0]) : pair! % 2
        ])
      : null;
    const experiment = trial?.id ?? null;
    let target = editorial(index);
    const adjustments: string[] = [];
    if (adaptive && !prior && !trial) {
      const base = timeBucket(at);
      const measured = bestHour(base);
      const hour =
        allocation === "explore"
          ? base - 1
          : measured
            ? parseInt(measured.value)
            : base;
      const proposed = localToUTC(clock.day, hour, 15);
      if (
        proposed !== at &&
        ![...posts.map((p) => p.scheduled_at), ...ideas.map((c) => c.at)].some(
          (t) => Math.abs(Date.parse(t) - Date.parse(proposed)) < 90 * 60000,
        )
      ) {
        at = proposed;
        clock = easternClock(new Date(at));
        adjustments.push(
          hour +
            " ET · " +
            (allocation === "explore"
              ? "timing exploration"
              : measured!.n + " mature posts"),
        );
      }
      const original = target;
      if (
        target === "Product demo" &&
        historyHooks.filter((h) => h === "demonstration").length >= 6 &&
        index % 2 === 0
      )
        target = "Relatable humor";
      else if (allocation === "exploit" && [4, 14].includes(index % 20)) {
        if (voice) target = voice === "dry" ? "Relatable humor" : "Education";
        else if (lead)
          target =
            lead.value === "punchline"
              ? "Relatable humor"
              : lead.value === "demonstration"
                ? "Product demo"
                : "Education";
      }
      if (target !== original)
        adjustments.push(
          original +
            " → " +
            target +
            " · " +
            (original === "Product demo"
              ? "demo repetition"
              : voice
                ? "matched voice result"
                : "smoothed hook signal"),
        );
    }
    const wantVisual = config.visuals && !trial && index % 20 !== 3;
    const topics = ideas.slice(-5).map((c) => c.topic);
    const signal =
      signals.find((s) => s.source !== "US calendar hypothesis") ??
      seasonal(at);
    const options: {
      mix: Mix;
      slug: string;
      topic: string;
      text: string;
      media: Media | null;
      style: string;
      category: string;
      hook: string;
      rank: number;
      brief: string;
      reason: string;
    }[] = [];
    for (const [i, [slug, topic, joke, tip, brief]] of library.entries()) {
      const assetKey = pictures.get(slug) ?? slug;
      const asset = assets[assetKey];
      const generated = slug.startsWith("cloud-");
      if (!asset && !generated) continue;
      const demo = asset?.mime === "video/mp4";
      if (demo && target !== "Product demo") continue;
      if ((demo && !wantVisual) || (trial && i < 6) || (!wantVisual && i < 3))
        continue;
      if (ideas.slice(-24).some((c) => c.slug === slug)) continue;
      if (
        !trial &&
        assigned.some(
          (a) =>
            a.slug === slug &&
            !assigned.some(
              (b) =>
                a.pair === b.pair &&
                a.experiment === b.experiment &&
                a.variant !== b.variant,
            ),
        )
      )
        continue;
      if (open && trial && topic !== open.topic) continue;
      const available =
        wantVisual &&
        !!asset &&
        !usage.has(asset.sha256) &&
        !recentMedia.slice(-8).some((m) => family(m.key) === assetKey);
      if (i < 6 && !available) continue;
      const media = available ? asset : null;
      const extraDemo = target === "Product demo" && demos[slug];
      const unusual = target === "Unconventional" && odd[slug];
      const choices: [boolean, string, Mix][] =
        trial || target === "Lifestyle"
          ? [
              [true, joke, "Lifestyle"],
              [false, tip, "Lifestyle"],
            ]
          : demo
            ? [
                [true, joke, "Product demo"],
                [false, tip, "Product demo"],
              ]
            : extraDemo
              ? [[false, extraDemo, "Product demo"]]
              : unusual
                ? [[true, unusual, "Unconventional"]]
                : target === "Unconventional" && generated
                  ? [[true, joke, "Unconventional"]]
                  : [
                      [true, joke, "Relatable humor"],
                      [false, tip, "Education"],
                    ];
      for (const [dry, line, mix] of choices) {
        if (
          (variant === "dry" && !dry) ||
          (variant === "practical" && dry) ||
          (allocation === "explore" && !dry)
        )
          continue;
        if (trial?.id === "opening" && dry) continue;
        const question =
          variant === "question" ||
          (!trial && mix === "Education" && index % 7 === 0);
        const link =
          demo && !dry && allowLink && !linkedDays.has(clock.day)
            ? campaignLink(l.env.APPLE_CAMPAIGN_URL)
            : null;
        const text =
          (question ? questions(topic) + "\n" + line : line) +
          (link ? "\n\n" + link : "");
        if (used.has(text) || used.has(line)) continue;
        const style = dry ? "dry" : "practical",
          category =
            mix === "Product demo"
              ? "product"
              : dry
                ? "humor"
                : question
                  ? "question"
                  : "everyday",
          hook =
            mix === "Product demo"
              ? "demonstration"
              : question
                ? "question"
                : dry
                  ? "punchline"
                  : "practical tip";
        const tags =
          applied && allocation === "exploit"
            ? features(
                {
                  text,
                  category,
                  topic,
                  style,
                  hook_type: hook,
                  media_json: JSON.stringify(media ? [media] : []),
                  campaign_link: link,
                  scheduled_at: at,
                  published_at: null,
                },
                clock,
              )
            : null;
        const boost = tags
          ? Math.max(-1.5, Math.min(1.5, model.predict(tags) * 80)) +
            results.reduce(
              (n, r) =>
                n +
                (r.winner
                  ? r.winner ===
                    (r.id === "voice"
                      ? style
                      : question
                        ? "question"
                        : "statement")
                    ? 0.65
                    : -0.65
                  : 0),
              0,
            )
          : 0;
        const trend = allocation === "explore" && topic === signal.topic;
        const rank =
          boost +
          (mix === target ? 12 : 0) +
          (generated &&
          (trial ||
            !wantVisual ||
            target === "Unconventional" ||
            (adaptive && (media || allocation === "explore")))
            ? 8
            : 0) +
          (demo ? 3 : 0) +
          (media ? 4 : 0) +
          (media && i < 6 ? 3 : 0) -
          (demo && ideas.slice(-5).some((c) => c.media?.mime === "video/mp4")
            ? 5
            : 0) +
          (trend ? 3 : 0) -
          (topics.includes(topic) ? 2 : 0) -
          (media && visuals.slice(-5).some((v) => near(v, asset.dhash))
            ? 2
            : 0) +
          // Use rotation as a tiebreaker. Keep its influence identical in the
          // counterfactual so only observed performance can change those ranks.
          ((i * 37 + index * 17 + (dry ? index * 9 : 5)) % 103) / 1030;
        options.push({
          mix,
          text,
          slug,
          media,
          topic,
          style,
          category,
          hook,
          rank,
          brief,
          reason: trial
            ? "Matched " + trial.id + " pair " + (pair! + 1) + " · " + variant
            : trend
              ? "Explore " + signal.source + " · " + topic
              : applied && allocation === "exploit"
                ? "Mature model · " +
                  model.n +
                  " posts · ranking adjustment " +
                  boost.toFixed(2)
                : "Rotate topics, opening lines and visual scenes.",
        });
      }
    }
    // Keep both sides of a planned pair viable. When a matching topic runs out, allow
    // the alternate caption of the same scene without repeating the asset.
    if (trial && open && !options.length && trial.id === "voice") {
      const scene = library.find((s) => s[0] === open.slug);
      if (!scene) continue;
      const dry = variant === "dry",
        text =
          variant === "question"
            ? questions(open.topic) + "\n" + scene[3]
            : dry
              ? scene[2]
              : scene[3];
      options.push({
        mix: "Lifestyle",
        slug: open.slug,
        text,
        topic: open.topic,
        brief: scene[4],
        rank: 0,
        media: null,
        category: dry ? "humor" : "everyday",
        style: dry ? "dry" : "practical",
        hook: dry ? "punchline" : "practical tip",
        reason: "Matched pair " + (pair! + 1),
      });
    }
    options.sort((a, b) => b.rank - a.rank);
    const option = options.find((o) => quality(o.text, texts, o.category).pass);
    if (!option) continue;
    const { rank, ...choice } = option;
    const score = Math.round(
      100 -
        25 *
          Math.max(
            0,
            ...texts.slice(-60).map((t) => similarity(t, choice.text)),
          ),
    );
    const draft = {
      ...choice,
      reason: [choice.reason, ...adjustments].join(" · "),
      id: uuid(),
      at,
      index,
      lane: allocation,
      score,
      experiment,
      variant,
      pair,
      origin: choice.slug.startsWith("cloud-")
        ? "Workers AI · original"
        : choice.slug.startsWith("idea")
          ? "Local Apple model · owner review"
          : choice.media?.mime === "video/mp4"
            ? "Simulator"
            : choice.media?.mime === "image/png"
              ? "Fictional AI photo"
              : choice.media
                ? "Original photo diary"
                : "Editorial text",
    };
    const card = {
      ...draft,
      revision: await hash(JSON.stringify([l.scope, draft])),
    };
    if (card.media) {
      usage.add(card.media.sha256);
      visuals.push(assets[pictures.get(card.slug) ?? card.slug].dhash);
      recentMedia.push(card.media);
    }
    if (choice.text.includes("https://")) linkedDays.add(clock.day);
    texts.push(choice.text);
    used.add(choice.text);
    for (const line of choice.text.split("\n")) used.add(line);
    existing.push(card);
    made.push(card);
    ideas.push(card);
  }
  return made;
}
