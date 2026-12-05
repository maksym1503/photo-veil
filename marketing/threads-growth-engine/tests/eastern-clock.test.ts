import { test } from "node:test";
import assert from "node:assert/strict";
import { easternClock, localDay } from "../src/schedule";
test("one Eastern clock matches independent date-only formatter over DST and year boundaries", () => {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  for (const center of [
    "2026-03-08T07:00:00Z",
    "2026-11-01T06:00:00Z",
    "2027-01-01T05:00:00Z",
  ]) {
    const at = Date.parse(center);
    for (let offset = -36; offset <= 36; offset++) {
      const d = new Date(at + offset * 3600000);
      assert.equal(easternClock(d).day, day.format(d));
      assert.equal(localDay(d), day.format(d));
    }
  }
});
test("last two minutes preserve exact 23:58 boundary and fresh midnight reset", () => {
  for (const [iso, minutes, blocked, day] of [
    ["2026-12-05T04:57:59.999Z", 1437, false, "2026-12-04"],
    ["2026-12-05T04:58:00.000Z", 1438, true, "2026-12-04"],
    ["2026-12-05T04:59:59.999Z", 1439, true, "2026-12-04"],
    ["2026-12-05T05:00:00.000Z", 0, false, "2026-12-05"],
  ] as const) {
    const clock = easternClock(new Date(iso));
    assert.equal(clock.day, day);
    assert.equal(clock.minuteOfDay, minutes);
    assert.equal(clock.minuteOfDay >= 1438, blocked);
  }
});
test("native IANA spring and fall wall times are preserved; invalid clocks fail closed", () => {
  assert.equal(easternClock(new Date("2026-03-08T06:59:00Z")).minuteOfDay, 119);
  assert.equal(easternClock(new Date("2026-03-08T07:00:00Z")).minuteOfDay, 180);
  assert.equal(easternClock(new Date("2026-11-01T05:59:00Z")).minuteOfDay, 119);
  assert.equal(easternClock(new Date("2026-11-01T06:00:00Z")).minuteOfDay, 60);
  assert.throws(() => easternClock(new Date(NaN)), /invalid_schedule_clock/);
});
