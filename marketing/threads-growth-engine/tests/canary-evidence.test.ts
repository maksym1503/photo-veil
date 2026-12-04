import { test } from "node:test";
import assert from "node:assert/strict";
import { certifyCanaryTelemetry } from "../scripts/canary-evidence.mjs";
const now = Date.parse("2026-12-04T10:10:00Z");
const health = {
  checked_at: "2026-12-04T10:10:00Z",
  window_start: "2026-12-04T10:00:00Z",
  window_end: "2026-12-04T10:10:00Z",
  last_sample_at: "2026-12-04T10:09:00Z",
  valid: 1,
  sample_count: 10,
  max_p99_ms: 8,
  errors: 0,
  incidents_json: "[]",
};
const post = {
  id: "intro",
  account_id: "account",
  status: "published",
  remote_id: "real-id",
  permalink: "https://www.threads.com/@example/post/test",
  published_at: "2026-12-04T10:05:00Z",
};
const reservation = {
  post_id: "intro",
  account_id: "account",
  reserved_at: "2026-12-04T10:04:59Z",
};
test("canary accepts only an observed interval covering dispatch and post-publication samples", () => {
  assert.equal(
    certifyCanaryTelemetry(health, post, reservation, now).remoteId,
    "real-id",
  );
});
test("pre-canary observations cannot unlock the reviewed queue", () => {
  assert.throws(() =>
    certifyCanaryTelemetry(
      { ...health, last_sample_at: "2026-12-04T10:04:00Z" },
      post,
      reservation,
      now,
    ),
  );
});
test("a later healthy interval excluding dispatch cannot certify the canary", () => {
  assert.throws(() =>
    certifyCanaryTelemetry(
      { ...health, window_start: "2026-12-04T10:06:00Z" },
      post,
      reservation,
      now,
    ),
  );
});
test("non-finite times, missing observations, stale health and over-budget CPU fail closed", () => {
  for (const patch of [
    { last_sample_at: null },
    { checked_at: "bad" },
    { sample_count: 0 },
    { max_p99_ms: 11 },
    { errors: 1 },
    { checked_at: "2026-12-04T09:00:00Z" },
    { window_end: "2026-12-04T10:06:00Z" },
    { incidents_json: "bad" },
  ])
    assert.throws(() =>
      certifyCanaryTelemetry({ ...health, ...patch }, post, reservation, now),
    );
});
test("canary evidence cannot be substituted across accounts or unrelated reservations", () => {
  assert.throws(() =>
    certifyCanaryTelemetry(
      health,
      post,
      { ...reservation, account_id: "another" },
      now,
    ),
  );
  assert.throws(() =>
    certifyCanaryTelemetry(
      health,
      post,
      { ...reservation, post_id: "another" },
      now,
    ),
  );
});
