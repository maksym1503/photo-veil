import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { quality, similarity, type Quality } from "../src/content";

// Frozen original predicates: repeated normalization, three independent history scans,
// intersection over the first set and materialized union. No production cache/helpers.
const normalize = (text: string) =>
  text.toLowerCase().replace(/\s+/g, " ").trim();
const opening = (text: string) =>
  normalize(text).split(/\s+/).slice(0, 4).join(" ");
function originalSimilarity(a: string, b: string) {
  const words = (text: string) =>
    new Set(
      normalize(text)
        .replace(/[^a-z0-9 ]/g, "")
        .split(" ")
        .filter((x) => x.length > 2),
    );
  const x = words(a),
    y = words(b);
  return (
    [...x].filter((word) => y.has(word)).length /
    Math.max(1, new Set([...x, ...y]).size)
  );
}
function originalQuality(
  text: string,
  history: string[] = [],
  category = "everyday",
): Quality {
  const issues: string[] = [];
  const check = (name: string, pass: boolean) => {
    if (!pass) issues.push(name);
    return pass;
  };
  const checks = {
    length: check(
      "length",
      new TextEncoder().encode(text).length <= 500 && text.trim().length >= 20,
    ),
    category: check(
      "category",
      ["everyday", "humor", "story", "product", "question"].includes(category),
    ),
    duplicate: check(
      "duplicate",
      !history.some((x) => normalize(x) === normalize(text)),
    ),
    similarity: check(
      "similarity",
      !history.some((x) => originalSimilarity(x, text) > 0.72),
    ),
    opening: check(
      "repeated_opening",
      !history.some((x) => opening(x) === opening(text)),
    ),
    brand: check(
      "banned_phrase",
      !/delve|game.changer|in today.s digital|unlock the power|peace of mind|you won.t believe|comment yes|like and share|tag three|100% (safe|secure)|military.grade/i.test(
        text,
      ),
    ),
    facts: check(
      "unsupported_claim",
      !/end.to.end encrypt|guarantee|unlimited free|video edit|removes? (every|all) (trace|metadata)|prevent(s)? identity theft|we never collect|AI.proof|our users (say|love)|five.star/i.test(
        text,
      ),
    ),
    format: check(
      "robotic_format",
      !/^\s*(\*\*|#|1\.)/m.test(text) && !/(🔥|🚀|💯)/u.test(text),
    ),
    links: check(
      "unapproved_link",
      [...text.matchAll(/https?:\/\/[^\s]+/g)].every((m) => {
        try {
          const u = new URL(m[0]);
          return (
            u.protocol === "https:" &&
            u.hostname === "apps.apple.com" &&
            u.pathname.endsWith("/id6822230720")
          );
        } catch {
          return false;
        }
      }),
    ),
  };
  return {
    score: Math.max(0, 100 - issues.length * 20),
    pass: issues.length === 0,
    issues,
    checks,
  };
}
const edges = [
  "",
  "a an to of",
  "12 123 1234",
  "Alpha, beta gamma delta!",
  "  ALPHA\tBETA\nGAMMA delta  ",
  "alpha-beta gamma_delta",
  "é résumé café",
  "e\u0301 re\u0301sume\u0301",
  "İSTANBUL Straße ß",
  "東京 写真 個人情報",
  "Фото приватність",
  "😀😎",
  "\ud800 lone surrogate",
  "photo\u0000private",
  "photo\u00a0sharing\u2003check\u2028now",
  "one two three four five",
  "one two three four six",
];
function equivalent(text: string, history: string[], category = "everyday") {
  assert.deepEqual(
    quality(text, history, category),
    originalQuality(text, history, category),
  );
}

test("fused scan preserves complete results across editorial histories and adversarial Unicode/punctuation", () => {
  const calendar = JSON.parse(
    readFileSync(new URL("../content/calendar.json", import.meta.url), "utf8"),
  ) as { text: string; category: string }[];
  for (const p of calendar)
    equivalent(
      p.text,
      calendar.filter((x) => x !== p).map((x) => x.text),
      p.category,
    );
  for (const text of edges) {
    equivalent(text, edges);
    equivalent(text, []);
    for (const peer of edges)
      assert.equal(similarity(text, peer), originalSimilarity(text, peer));
  }
});

test("independent history matches and simultaneous failures retain original checks and issue order", () => {
  const text =
    "**Guarantee game-changer video editing at https://example.invalid 🚀";
  for (const history of [
    [text],
    [...edges, text],
    ["different words completely", text, text.toUpperCase()],
  ]) {
    equivalent(text, history, "unsupported");
    assert.deepEqual(quality(text, history, "unsupported").issues, [
      "category",
      "duplicate",
      "similarity",
      "repeated_opening",
      "banned_phrase",
      "unsupported_claim",
      "robotic_format",
      "unapproved_link",
    ]);
  }
  const candidate = "one two three four five six seven eight";
  equivalent(candidate, [
    "one two three four changed changed changed",
    "zero two three four five six seven eight",
  ]);
  // Duplicate/opening can match while punctuation removal leaves both token sets empty.
  equivalent("ééé ééé ééé ééé ééé ééé", ["ÉÉÉ ÉÉÉ ÉÉÉ ÉÉÉ ÉÉÉ ÉÉÉ"]);
  assert.equal(
    quality("ééé ééé ééé ééé ééé ééé", ["ÉÉÉ ÉÉÉ ÉÉÉ ÉÉÉ ÉÉÉ ÉÉÉ"]).checks
      .similarity,
    true,
  );
});

test("smaller-set intersection remains symmetric with exact greater-than0.72 boundary", () => {
  const all = Array.from(
    { length: 25 },
    (_, i) => "word" + String(i).padStart(2, "0"),
  );
  for (const size of [0, 1, 17, 18, 19, 25]) {
    const short = all.slice(0, size).join(" "),
      long = all.join(" ");
    assert.equal(similarity(short, long), size / 25);
    assert.equal(similarity(long, short), size / 25);
    equivalent(short, [long]);
    equivalent(long, [short]);
    assert.equal(quality(short, [long]).checks.similarity, size <= 18);
  }
});

test("histories larger than bounded cache and uncached long strings preserve cold/warm verdicts", () => {
  const history = Array.from(
    { length: 310 },
    (_, i) =>
      `History ${i} paper label mirror event ` + "x".repeat(i % 2 ? 2050 : 30),
  );
  const text =
    "Before sharing a kitchen photo, move paperwork off the counter.";
  for (const candidate of [text, history[0], history[309], text.repeat(40)]) {
    const expected = originalQuality(candidate, history);
    assert.deepEqual(quality(candidate, history), expected);
    assert.deepEqual(quality(candidate, history), expected);
  }
});

test("sparse history arrays retain original some() hole behavior", () => {
  const history = new Array<string>(100);
  history[47] =
    "Before sharing a kitchen photo, move paperwork off the counter.";
  equivalent(history[47], history);
  equivalent(
    "Another useful suggestion for reviewing a family photo.",
    history,
  );
  equivalent(
    "An image review before sharing deserves a careful look.",
    new Array<string>(10),
  );
});

test("uncached history is normalized once per inspected row, including long entries", () => {
  const history = Array.from(
    { length: 100 },
    (_, i) => `Unique uncached entry ${i} ` + "q".repeat(2050),
  );
  const original = String.prototype.toLowerCase,
    counts = new Map<string, number>();
  String.prototype.toLowerCase = function (this: string) {
    const value = String(this);
    counts.set(value, (counts.get(value) || 0) + 1);
    return original.call(this);
  };
  try {
    quality(
      "Before sharing a kitchen photo, move paperwork off the counter.",
      history,
    );
  } finally {
    String.prototype.toLowerCase = original;
  }
  for (const text of history) assert.equal(counts.get(text), 1);
});
