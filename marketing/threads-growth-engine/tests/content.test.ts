import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  quality,
  similarity,
  campaignLink,
  validateMedia,
  classifyReply,
} from "../src/content";
import { APP_STORE } from "../src/types";
import { slots, localToUTC, localDay, retryAt } from "../src/schedule";
import { learn, performance, parseMetric } from "../src/analytics";
test("all 98 seed drafts pass actual runtime filters against all peers", () => {
  const posts = JSON.parse(
    readFileSync(new URL("../content/calendar.json", import.meta.url), "utf8"),
  );
  assert.equal(posts.length, 98);
  for (const p of posts) {
    const q = quality(
      p.text,
      posts.filter((x: any) => x.id !== p.id).map((x: any) => x.text),
      p.category,
    );
    assert.equal(q.pass, true, p.id + ":" + q.issues.join(","));
  }
  assert.equal(posts.filter((p: any) => p.campaign_link).length, 28);
  assert.equal(
    new Set(posts.map((p: any) => localDay(new Date(p.scheduled_at)))).size,
    14,
  );
});
test("filters duplicate, semantic repetition, unsupported claims, bait and byte length", () => {
  assert.equal(
    quality("This is a useful original privacy tip about a family photo.", [
      "This is a useful original privacy tip about a family photo.",
    ]).pass,
    false,
  );
  assert.equal(
    similarity("check the mirror for faces", "check the mirror for faces"),
    1,
  );
  for (const text of [
    "Like and share this game-changer for unlimited free video editing.",
    "🔥".repeat(150),
    "Vail guarantees perfect privacy for your entire family.",
  ])
    assert.equal(quality(text).pass, false);
  assert.equal(
    quality("Before sending a screenshot, check the notification banner.").pass,
    true,
  );
});
test("App Store campaigns require genuine provider token and supported Apple parameters", () => {
  assert.equal(campaignLink(), APP_STORE);
  const good = APP_STORE + "?pt=12345&ct=threads-launch&mt=8";
  assert.equal(campaignLink(good), good);
  for (const bad of [
    APP_STORE + "?ct=invented",
    APP_STORE + "?pt=nope&ct=x&mt=8",
    "https://evil.example/?pt=123&ct=x&mt=8",
  ])
    assert.throws(() => campaignLink(bad));
});
test("approved media validates identity, size, alt, type and traversal", () => {
  const m = {
    key: "card.png",
    sha256: "a".repeat(64),
    alt: "A privacy checklist card",
    approved: true,
    width: 1080,
    height: 1350,
    bytes: 1024,
    mime: "image/png",
  };
  assert.equal(validateMedia(m), true);
  for (const b of [
    { key: "../secret.png" },
    { approved: false },
    { bytes: 9000000 },
    { alt: "" },
    { mime: "image/svg+xml" },
    { width: 1 },
  ])
    assert.equal(validateMedia({ ...m, ...b }), false);
});
test("IANA schedule respects both US DST transitions", () => {
  assert.equal(localToUTC("2027-03-13", 10, 0), "2027-03-13T15:00:00.000Z");
  assert.equal(localToUTC("2027-03-14", 10, 0), "2027-03-14T14:00:00.000Z");
  assert.equal(localToUTC("2027-11-06", 10, 0), "2027-11-06T14:00:00.000Z");
  assert.equal(localToUTC("2027-11-07", 10, 0), "2027-11-07T15:00:00.000Z");
});
test("7 and 5 slots distribute across US daytime with bounded jitter", () => {
  for (const n of [5, 7]) {
    const a = slots("2027-03-14", n, () => 0.5);
    assert.equal(a.length, n);
    assert.equal(new Set(a).size, n);
    assert.equal(localDay(new Date(a[0])), "2027-03-14");
    for (let i = 1; i < a.length; i++)
      assert.ok(Date.parse(a[i]) - Date.parse(a[i - 1]) >= 60 * 60000);
  }
  assert.throws(() => slots("2027-03-14", 100));
  assert.equal(Date.parse(retryAt(1, 0, () => 0.5)), 60000);
  assert.equal(Date.parse(retryAt(8, 0, () => 0.5)), 3600000);
});
test("metrics preserve unavailable vs true zero", () => {
  assert.equal(parseMetric({ data: [] }), null);
  assert.equal(parseMetric({ data: [{ values: [{ value: 0 }] }] }), 0);
  assert.equal(performance({ views: null }), null);
  assert.ok(
    performance({ views: 0, likes: 0, replies: 0, reposts: 0, quotes: 0 })! > 0,
  );
});
test("strategy refuses tiny samples and changes gradually only with mature evidence", () => {
  const mix = {
    everyday: 0.3,
    humor: 0.25,
    story: 0.2,
    product: 0.1,
    question: 0.15,
  };
  assert.equal(
    learn(
      [{ category: "humor", metrics: { views: 100000, likes: 10000 } }],
      mix,
    ).changed,
    false,
  );
  const samples = Object.keys(mix).flatMap((category) =>
    Array.from({ length: 8 }, () => ({
      category,
      metrics: {
        views: 1000,
        likes: category === "humor" ? 100 : 5,
        replies: 0,
        reposts: 0,
        quotes: 0,
      },
    })),
  );
  const r = learn(samples, mix);
  assert.equal(r.changed, true);
  assert.ok(r.mix.humor > mix.humor);
  assert.ok(
    Math.abs(Object.values(r.mix).reduce((a, b) => a + b, 0) - 1) < 1e-10,
  );
  for (const k of Object.keys(mix))
    assert.ok(Math.abs(r.mix[k] - mix[k as keyof typeof mix]) < 0.04);
});
test("reply categories cover relevant inbound feedback", () => {
  assert.equal(classifyReply("Can it blur faces?"), "genuine_question");
  assert.equal(
    classifyReply("It keeps crashing, not working"),
    "technical_support",
  );
  assert.equal(classifyReply("Please add another feature"), "feature_request");
  assert.equal(
    classifyReply("Buy followers https://spam.test"),
    "spam_or_abuse",
  );
  assert.equal(classifyReply("This is confusing"), "constructive_criticism");
  assert.equal(classifyReply("Nice work"), "positive_feedback");
});

test("partial unavailable metrics cannot become a zero score or strategy sample", () => {
  assert.equal(
    performance({
      views: 1000,
      likes: null,
      replies: 0,
      reposts: 0,
      quotes: 0,
    }),
    null,
  );
  assert.equal(
    performance({
      views: 1000,
      likes: 10,
      replies: 0,
      reposts: 0,
      quotes: 0,
      shares: null,
    }),
    performance({
      views: 1000,
      likes: 10,
      replies: 0,
      reposts: 0,
      quotes: 0,
      shares: 90,
    }),
  );
});
test("seed uses varied US daytime minutes, useful hook types and clearly hypothetical scenarios", () => {
  const posts = JSON.parse(
    readFileSync(new URL("../content/calendar.json", import.meta.url), "utf8"),
  );
  const clocks = posts.map((p: any) =>
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(p.scheduled_at)),
  );
  assert.ok(new Set(clocks).size > 50);
  assert.ok(
    posts.every((p: any) =>
      ["question", "checklist", "scenario", "demonstration", "humor"].includes(
        p.hook_type,
      ),
    ),
  );
  for (const p of posts.filter((p: any) => p.category === "story"))
    assert.ok(!/\bwe\b|\bour\b|A friend (sent|was|asked)/i.test(p.text), p.id);
});
