import { test } from "node:test";
import assert from "node:assert/strict";
import { sharedCoverage } from "../scripts/rehearsal-evidence.mjs";
const last = {
  startedAt: "2026-12-05T12:05:01.345Z",
  finishedAt: "2026-12-05T12:05:01.678Z",
  httpStatus: 200,
};
const row = (
  datetime: string,
  version = "final",
  httpResponseStatus = 200,
) => ({ dimensions: { datetime, scriptVersion: version, httpResponseStatus } });
test("early aggregate samples cannot certify final probe bucket coverage", () => {
  assert.equal(
    sharedCoverage([row("2026-12-05T12:04:59Z")], "final", last).complete,
    false,
  );
  assert.equal(
    sharedCoverage([row("2026-12-05T12:05:01Z", "old")], "final", last)
      .complete,
    false,
  );
  assert.equal(
    sharedCoverage([row("2026-12-05T12:05:01Z", "final", 409)], "final", last)
      .complete,
    false,
  );
  assert.equal(sharedCoverage([], "final", last).complete, false);
});
test("matching final bucket is sampled coverage only, not phase or invocation attribution", () => {
  const evidence = sharedCoverage([row("2026-12-05T12:05:01Z")], "final", last);
  assert.equal(evidence.complete, true);
  assert.match(evidence.scope, /not proof of every invocation/);
  assert.equal(
    sharedCoverage(
      [row("2026-12-05T12:05:01Z", "final", 409)],
      "final",
      last,
      "durable",
    ).complete,
    true,
  );
  assert.equal(sharedCoverage([row("invalid")], "final", last).complete, false);
  assert.equal(
    sharedCoverage([row("2026-12-05T12:05:01Z")], "final", {
      ...last,
      finishedAt: undefined,
    }).complete,
    false,
  );
});

test("later unrelated request and malformed/reversed completion cannot cover the probe", () => {
  assert.equal(
    sharedCoverage([row("2026-12-05T12:06:01Z")], "final", last).complete,
    false,
  );
  for (const finishedAt of ["bad", "2026-12-05T12:04:59Z"])
    assert.equal(
      sharedCoverage([row("2026-12-05T12:05:01Z")], "final", {
        ...last,
        finishedAt,
      }).complete,
      false,
    );
});

test("the immediately following second is outside the completed probe bucket", () => {
  assert.equal(
    sharedCoverage([row("2026-12-05T12:05:02Z")], "final", last).complete,
    false,
  );
  const crossing = {
    ...last,
    startedAt: "2026-12-05T12:05:59.950Z",
    finishedAt: "2026-12-05T12:06:00.250Z",
  };
  assert.equal(
    sharedCoverage([row("2026-12-05T12:06:00Z")], "final", crossing).complete,
    true,
  );
  assert.equal(
    sharedCoverage([row("2026-12-05T12:06:01Z")], "final", crossing).complete,
    false,
  );
});

test("periodic usage must cover completion minute across a minute boundary", async () => {
  const { periodicCoverage } =
    await import("../scripts/rehearsal-evidence.mjs");
  const crossing = {
    startedAt: "2026-12-05T12:05:59.950Z",
    finishedAt: "2026-12-05T12:06:00.250Z",
  };
  assert.equal(
    periodicCoverage([row("2026-12-05T12:05:59Z")], crossing),
    false,
  );
  assert.equal(periodicCoverage([row("2026-12-05T12:06:00Z")], crossing), true);
  assert.equal(
    periodicCoverage([row("2026-12-05T12:07:00Z")], crossing),
    false,
  );
  assert.equal(periodicCoverage([], crossing), false);
  assert.equal(
    periodicCoverage([row("2026-12-05T12:06:00Z")], {
      ...crossing,
      finishedAt: "bad",
    }),
    false,
  );
});
