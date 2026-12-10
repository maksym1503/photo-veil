import { test } from "node:test";
import assert from "node:assert/strict";
import {
  quality,
  similarity,
  opening,
  warmTextSignatures,
  type Quality,
} from "../src/content";
import { EDITORIAL_TEXT_CORPUS } from "../src/editorial-corpus";
import { validateFeatureClaims } from "../src/exchange";

// Frozen original checks, without a cache, so prewarming cannot redefine its own reference.
const normalize = (text: string) =>
  text.toLowerCase().replace(/\s+/g, " ").trim();
const originalOpening = (text: string) =>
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
let serial = 0;
function evict() {
  for (let i = 0, generation = serial++; i < 300; i++)
    opening(`Prewarm eviction ${generation} ${i} paper label mirror`);
}
function observe() {
  const original = String.prototype.toLowerCase,
    counts = new Map<string, number>();
  String.prototype.toLowerCase = function (this: string) {
    const text = String(this);
    counts.set(text, (counts.get(text) || 0) + 1);
    return original.call(this);
  };
  return {
    counts,
    restore: () => {
      String.prototype.toLowerCase = original;
    },
  };
}

test("module initialization warms all85 exact corpus inputs without evaluating a quality verdict", async () => {
  assert.equal(EDITORIAL_TEXT_CORPUS.length, 85);
  const observation = observe();
  try {
    const fresh = await import(
      new URL(
        "../src/content.ts?signature-prewarm-init=" + serial++,
        import.meta.url,
      ).href
    );
    for (const text of EDITORIAL_TEXT_CORPUS)
      assert.equal(observation.counts.get(text), 1);
    for (const text of EDITORIAL_TEXT_CORPUS) fresh.opening(text);
    for (const text of EDITORIAL_TEXT_CORPUS)
      assert.equal(observation.counts.get(text), 1);
  } finally {
    observation.restore();
  }
});

test("legacy complete verdicts agree before warming, after warming and after eviction for all reviewed texts", () => {
  for (const text of EDITORIAL_TEXT_CORPUS) {
    const history = EDITORIAL_TEXT_CORPUS.filter((peer) => peer !== text),
      expected = originalQuality(text, history);
    evict();
    assert.deepEqual(quality(text, history), expected);
    warmTextSignatures(EDITORIAL_TEXT_CORPUS);
    assert.deepEqual(quality(text, history), expected);
    evict();
    assert.deepEqual(quality(text, history), expected);
  }
});

test("warming is bounded to256 entries and preserves exact-key hit recency and normal LRU eviction", () => {
  const entries = Array.from(
      { length: 300 },
      (_, i) => `Prewarm bounded ${i} alpha beta gamma delta`,
    ),
    observation = observe();
  try {
    assert.equal(warmTextSignatures(entries), undefined);
    for (let i = 0; i < 256; i++)
      assert.equal(observation.counts.get(entries[i]), 1);
    for (let i = 256; i < 300; i++)
      assert.equal(observation.counts.get(entries[i]), undefined);
    opening(entries[0]);
    opening(entries[256]);
    opening(entries[0]);
    assert.equal(observation.counts.get(entries[0]), 1);
    opening(entries[1]);
    assert.equal(observation.counts.get(entries[1]), 2);
    const exact = "Prewarm Exact Key alpha beta gamma";
    warmTextSignatures([exact, exact.toUpperCase()]);
    assert.equal(observation.counts.get(exact), 1);
    assert.equal(observation.counts.get(exact.toUpperCase()), 1);
  } finally {
    observation.restore();
  }
});

test("edited and imported unknown text still runs every history, fact, format and link check", () => {
  const unknown = [
    "Imported unknown draft about checking a mirror before posting a photo.",
    EDITORIAL_TEXT_CORPUS[0] + " Edited after the review.",
    "**Guarantee game-changer video editing at https://example.invalid 🚀",
    "ééé ééé ééé ééé ééé ééé",
    "İSTANBUL Straße ß photo-sharing",
    "photo\u00a0sharing\u2003check\u2028now",
  ];
  for (const text of unknown)
    for (const history of [
      [text],
      [...EDITORIAL_TEXT_CORPUS, text.toUpperCase()],
      unknown,
    ]) {
      const expected = originalQuality(text, history, "unsupported");
      evict();
      assert.deepEqual(quality(text, history, "unsupported"), expected);
      warmTextSignatures([text, ...history]);
      assert.deepEqual(quality(text, history, "unsupported"), expected);
    }
  const invalid = unknown[2];
  warmTextSignatures([invalid]);
  const result = quality(invalid, [invalid], "unsupported");
  assert.deepEqual(result.issues, [
    "category",
    "duplicate",
    "similarity",
    "repeated_opening",
    "banned_phrase",
    "unsupported_claim",
    "robotic_format",
    "unapproved_link",
  ]);
});

test("prewarming cannot supply product feature authority or bypass current feature-reference validation", () => {
  const unverified = {
    text: "Veil removes every online photo automatically.",
    feature_refs: [] as any[],
    category: "product",
  };
  const unsupported = {
    text: "Veil provides unlimited free video editing.",
    feature_refs: [] as any[],
    category: "product",
  };
  const missingRef = {
    text: "Veil can blur faces.",
    feature_refs: [] as any[],
    category: "product",
  };
  warmTextSignatures([unverified.text, unsupported.text, missingRef.text]);
  assert.throws(
    () => validateFeatureClaims(unverified),
    /exchange_unverified_product_sentence/,
  );
  assert.throws(
    () => validateFeatureClaims(unsupported),
    /exchange_unsupported_feature_claim/,
  );
  assert.throws(
    () => validateFeatureClaims(missingRef),
    /exchange_missing_feature_reference/,
  );
  assert.doesNotThrow(() =>
    validateFeatureClaims({ ...missingRef, feature_refs: ["face_blur"] }),
  );
});

test("oversized inputs are not retained or warmed; full length and similarity verdicts remain unchanged", () => {
  const boundary = "Prewarm boundary alpha beta gamma".padEnd(2048, "x"),
    large = "Prewarm oversized alpha beta gamma".padEnd(2049, "x");
  const expected = originalQuality(large, [boundary]),
    observation = observe();
  try {
    warmTextSignatures([large, boundary]);
    assert.equal(observation.counts.get(large), undefined);
    assert.equal(observation.counts.get(boundary), 1);
    opening(large);
    opening(large);
    assert.equal(observation.counts.get(large), 2);
    assert.deepEqual(quality(large, [boundary]), expected);
    assert.equal(quality(large, [boundary]).checks.length, false);
    assert.equal(
      similarity(large, boundary),
      originalSimilarity(large, boundary),
    );
  } finally {
    observation.restore();
  }
});

test("prewarmed similarity keeps strict0.72 boundary and punctuation/Unicode normalization", () => {
  const words = Array.from(
    { length: 25 },
    (_, i) => "word" + String(i).padStart(2, "0"),
  );
  for (const count of [17, 18, 19]) {
    const a = words.slice(0, count).join(" "),
      b = words.join(" ");
    warmTextSignatures([a, b]);
    assert.equal(similarity(a, b), count / 25);
    assert.deepEqual(quality(a, [b]), originalQuality(a, [b]));
    assert.equal(quality(a, [b]).checks.similarity, count <= 18);
  }
  for (const text of [
    "alpha-beta",
    "é résumé café",
    "😀 東京",
    "\ud800 lone surrogate",
  ]) {
    warmTextSignatures([text]);
    assert.equal(opening(text), originalOpening(text));
    assert.equal(
      similarity(text, "alphabeta"),
      originalSimilarity(text, "alphabeta"),
    );
  }
});
