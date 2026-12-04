import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { quality, similarity, opening, Quality } from "../src/content";

// Frozen pre-optimization reference. Keep its repeated normalization and union Set.
const originalNormalize = (s: string) =>
  s.toLowerCase().replace(/\s+/g, " ").trim();
function originalSimilarity(a: string, b: string) {
  const words = (s: string) =>
    new Set(
      originalNormalize(s)
        .replace(/[^a-z0-9 ]/g, "")
        .split(" ")
        .filter((x) => x.length > 2),
    );
  const x = words(a),
    y = words(b);
  return (
    [...x].filter((w) => y.has(w)).length /
    Math.max(1, new Set([...x, ...y]).size)
  );
}
const originalOpening = (s: string) =>
  originalNormalize(s).split(/\s+/).slice(0, 4).join(" ");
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
      !history.some((x) => originalNormalize(x) === originalNormalize(text)),
    ),
    similarity: check(
      "similarity",
      !history.some((x) => originalSimilarity(x, text) > 0.72),
    ),
    opening: check(
      "repeated_opening",
      !history.some((x) => originalOpening(x) === originalOpening(text)),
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
const edge = [
  "",
  " ",
  "\t\n\r",
  "a an to of",
  "12 123 1234",
  "Alpha beta gamma delta",
  "  ALPHA\tBETA\nGAMMA  delta  ",
  "Alpha, beta gamma delta!",
  "alpha-beta gamma_delta",
  "é résumé café",
  "e\u0301 re\u0301sume\u0301",
  "İSTANBUL Straße ß",
  "STRASSE istanbul",
  "東京 写真 個人情報",
  "Фото приватність",
  "😀😎",
  "🔥 🚀 💯",
  "\ud800 lone surrogate",
  "photo\u0000private",
  "photo\u00a0sharing\u2003check\u2028now",
  "123...photo/sharing?",
  "one two three four five",
  "one two three four six",
  "one, two three four five",
  "# Header for a privacy post",
  "**Bold** useful detail",
  "1. Useful detail",
  "https://apps.apple.com/us/app/blur-watermark-metadata/id6822230720",
  "http://apps.apple.com/us/app/blur-watermark-metadata/id6822230720",
  "https://apps.apple.com/other/id0000000000",
  "https://example.invalid/path",
  "guaranteed game-changer for unlimited free video editing",
];
let flushSerial = 0;
function flush() {
  const generation = ++flushSerial;
  for (let i = 0; i < 256; i++)
    opening(`cold-flush-${generation}-${i} unique cache entry`);
}
function observeNormalization(fn: (counts: Map<string, number>) => void) {
  const original = String.prototype.toLowerCase,
    counts = new Map<string, number>();
  String.prototype.toLowerCase = function (this: string) {
    const key = String(this);
    counts.set(key, (counts.get(key) || 0) + 1);
    return original.call(this);
  };
  try {
    fn(counts);
  } finally {
    String.prototype.toLowerCase = original;
  }
}

test("original and optimized opening/Jaccard agree for Unicode, punctuation and empty-set pairs", () => {
  for (const a of edge) {
    assert.equal(opening(a), originalOpening(a));
    for (const b of edge)
      assert.equal(
        similarity(a, b),
        originalSimilarity(a, b),
        JSON.stringify([a, b]),
      );
  }
  assert.equal(similarity("a an of", "😀 東京"), 0);
  assert.equal(
    similarity("alpha-beta", "alphabeta"),
    1,
    "punctuation is removed, not tokenized as a space",
  );
});

test("strict similarity threshold remains greater-than0.72 including exact boundary", () => {
  const all = Array.from(
    { length: 25 },
    (_, i) => "word" + String(i).padStart(2, "0"),
  );
  for (const n of [17, 18, 19]) {
    const a = all.slice(0, n).join(" "),
      b = all.join(" ");
    assert.equal(similarity(a, b), n / 25);
    const q = quality(a, [b]);
    assert.deepEqual(q, originalQuality(a, [b]));
    assert.equal(q.checks.similarity, n <= 18);
  }
});

test("all98 real editorial fixtures and perturbations retain every quality flag and issue order", () => {
  const posts = JSON.parse(
    readFileSync(new URL("../content/calendar.json", import.meta.url), "utf8"),
  ) as { id: string; text: string; category: string }[];
  assert.equal(posts.length, 98);
  for (const p of posts) {
    const history = posts.filter((x) => x.id !== p.id).map((x) => x.text);
    assert.deepEqual(
      quality(p.text, history, p.category),
      originalQuality(p.text, history, p.category),
      p.id,
    );
    const modified = " \t" + p.text.toUpperCase() + "\n";
    assert.deepEqual(
      quality(modified, [p.text, ...history], p.category),
      originalQuality(modified, [p.text, ...history], p.category),
    );
  }
});

test("all independent length/category/facts/brand/format/link/history checks match the uncached original", () => {
  const samples = [
    ...edge,
    "x".repeat(19),
    "x".repeat(20),
    "x".repeat(500),
    "x".repeat(501),
    "😀".repeat(125),
    "😀".repeat(126),
    "A normal practical post about reviewing the exported image.",
  ];
  const histories = [
    [],
    ["Unrelated label in the kitchen scene."],
    ["one two three four five", "ALPHA beta gamma delta"],
    [...edge],
  ];
  for (const sample of samples)
    for (const history of histories)
      for (const category of [
        "everyday",
        "humor",
        "story",
        "product",
        "question",
        "invalid",
      ])
        assert.deepEqual(
          quality(sample, history, category),
          originalQuality(sample, history, category),
        );
});

test("cold then warm caches produce identical complete quality results", () => {
  for (const text of edge.slice(0, 16)) {
    const history = [...edge.slice(16), text.toUpperCase()];
    const expected = originalQuality(text, history);
    flush();
    const cold = quality(text, history);
    const warm = quality(text, history);
    assert.deepEqual(cold, expected);
    assert.deepEqual(warm, expected);
  }
});

test("LRU capacity is256 and hits refresh recency without a public cache mutation hook", () => {
  const keys = Array.from(
    { length: 257 },
    (_, i) => `lru-probe-${i} alpha beta gamma delta`,
  );
  observeNormalization((counts) => {
    for (let i = 0; i < 256; i++) opening(keys[i]);
    assert.equal(counts.get(keys[0]), 1);
    opening(keys[0]);
    assert.equal(counts.get(keys[0]), 1);
    opening(keys[256]);
    opening(keys[0]);
    assert.equal(counts.get(keys[0]), 1, "a recent hit survives insertion");
    opening(keys[1]);
    assert.equal(
      counts.get(keys[1]),
      2,
      "the least recently used entry was evicted",
    );
  });
  for (const key of [keys[0], keys[1], keys[256]])
    assert.equal(opening(key), originalOpening(key));
});

test("exact input keys stay distinct; a quality call normalizes its current/history signatures only once", () => {
  const candidate =
    "Quality-cache-probe candidate asks about a final image review.";
  const history = [
    "History-cache-probe one considers a paper label.",
    "History-cache-probe two checks a parking permit.",
    "History-cache-probe three reviews an event photo.",
  ];
  const upper = "EXACT-KEY-PROBE Alpha beta gamma",
    lower = "exact-key-probe alpha beta gamma";
  const expected = originalQuality(candidate, history);
  flush();
  observeNormalization((counts) => {
    const cold = quality(candidate, history);
    const warm = quality(candidate, history);
    assert.deepEqual(cold, expected);
    assert.deepEqual(warm, expected);
    assert.equal(counts.get(candidate), 1);
    for (const h of history) assert.equal(counts.get(h), 1);
    opening(upper);
    opening(lower);
    opening(upper);
    opening(lower);
    assert.equal(counts.get(upper), 1);
    assert.equal(counts.get(lower), 1);
  });
});

test("oversized signatures are computed without cache retention and preserve results", () => {
  const normal = "cache-boundary-probe alpha beta gamma".padEnd(2048, "x"),
    large = "oversized-probe alpha beta gamma".padEnd(2049, "x");
  const expectedNormal = originalOpening(normal),
    expectedLarge = originalOpening(large),
    expectedQuality = originalQuality(large, [normal]);
  observeNormalization((counts) => {
    assert.equal(opening(normal), expectedNormal);
    assert.equal(opening(normal), expectedNormal);
    assert.equal(counts.get(normal), 1);
    assert.equal(opening(large), expectedLarge);
    assert.equal(opening(large), expectedLarge);
    assert.equal(counts.get(large), 2);
  });
  assert.deepEqual(quality(large, [normal]), expectedQuality);
  assert.equal(similarity(large, normal), originalSimilarity(large, normal));
});

test("history-free quality checks avoid unused signature work while retaining exact verdicts", () => {
  const text = "History-free-probe asks about reviewing a shared photograph.";
  const expected = originalQuality(text, []);
  observeNormalization((counts) => {
    assert.deepEqual(quality(text, []), expected);
    assert.equal(counts.get(text), undefined);
  });
});
