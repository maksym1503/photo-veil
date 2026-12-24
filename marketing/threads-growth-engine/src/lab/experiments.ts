import { read, Sample } from "./learning";
import { Media } from "../types";
import { easternClock } from "../schedule";

export interface Card {
  id: string;
  revision: string;
  at: string;
  index: number;
  lane: string;
  mix?: string;
  topic: string;
  slug: string;
  text: string;
  brief: string;
  style: string;
  category: string;
  hook: string;
  media: Media | null;
  reason: string;
  score: number;
  origin: string;
  experiment: string | null;
  pair: number | null;
  variant: string | null;
}
export const trials = [
  {
    id: "voice",
    hypothesis:
      "A dry joke earns more actions per view than a practical tip about the same situation.",
    variants: ["practical", "dry"],
    next: "Test whether a direct question changes the result.",
  },
  {
    id: "opening",
    hypothesis:
      "An opening question beats a statement for everyday photo dilemmas.",
    variants: ["statement", "question"],
    next: "Replicate on new scenarios before scaling.",
  },
];
export function lane(index: number) {
  if (index % 4 === 1) return "experiment";
  if ([3, 10, 16].includes(index % 20)) return "explore";
  return "exploit";
}
export function evaluate(cards: Card[], samples: Sample[]) {
  const scored = new Map(
    samples
      .filter((s) => s.window_hours === 72)
      .map((s) => [s.id, { s, obs: read(s) }]),
  );
  return trials.map((trial) => {
    const assigned = cards.filter((c) => c.experiment === trial.id);
    const matched: number[][] = [];
    for (let pair = 0; pair < 12; pair++) {
      const arms = trial.variants.map((v) =>
        assigned.find((c) => c.pair === pair && c.variant === v),
      );
      const a = arms[0],
        b = arms[1];
      if (!a || !b || a.topic !== b.topic || a.media || b.media) continue;
      const x = scored.get(a.id),
        y = scored.get(b.id);
      if (
        !x?.obs ||
        !y?.obs ||
        x.s.text !== a.text ||
        y.s.text !== b.text ||
        x.s.scheduled_at !== a.at ||
        y.s.scheduled_at !== b.at ||
        x.s.media_json !== "[]" ||
        y.s.media_json !== "[]" ||
        x.s.campaign_link ||
        y.s.campaign_link ||
        Math.abs(
          easternClock(new Date(x.s.published_at!)).minuteOfDay -
            easternClock(new Date(y.s.published_at!)).minuteOfDay,
        ) > 60
      )
        continue;
      matched.push([
        x.obs.actions / x.obs.views,
        y.obs.actions / y.obs.views,
        x.obs.views,
        y.obs.views,
      ]);
    }
    const n = matched.length,
      wins = matched.filter(([a, b]) => b > a).length,
      losses = matched.filter(([a, b]) => a > b).length;
    const arms = trial.variants.map((name, i) => ({
      name,
      n,
      score: n ? matched.reduce((s, p) => s + p[i], 0) / n : null,
      views: matched.reduce((s, p) => s + p[i + 2], 0),
    }));
    // Pre-specified single look, two-sided exact sign test. No repeated peeking.
    const complete = n === 12,
      effective = wins + losses;
    let binomial = 1,
      sum = 1;
    for (let k = 1; k <= Math.min(wins, losses); k++) {
      binomial *= (effective + 1 - k) / k;
      sum += binomial;
    }
    const p = Math.min(1, (2 * sum) / 2 ** effective);
    const direction = wins > losses ? 1 : 0;
    const supported =
      complete &&
      p <= 0.025 &&
      arms.every((a) => a.views >= 100) &&
      arms[direction].score! > arms[1 - direction].score!;
    const winner = supported ? trial.variants[direction] : null;
    return {
      ...trial,
      arms,
      winner,
      status: complete ? "completed" : assigned.length ? "active" : "proposed",
      metric: "Mean actions per view at 72h",
      controls:
        "Text only, same topic, no link, within one Eastern hour. Alternating order. 12 pairs planned.",
      confidence:
        n +
        "/12 matched pairs from " +
        assigned.length +
        " assignments. " +
        (complete
          ? "Two-sided sign p=" +
            p.toFixed(4) +
            " (" +
            effective +
            " non-ties), threshold .025 and 100 views per arm. "
          : "Awaiting fixed sample. ") +
        "Posting day, wording and owner selection may confound results.",
      decision: winner
        ? "Supported association. Favor " + winner + " in future drafts."
        : complete
          ? "Inconclusive. Keep both formats."
          : "Hold allocation until mature matched pairs arrive.",
    };
  });
}
