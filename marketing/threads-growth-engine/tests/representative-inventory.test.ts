import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { representativeInventory } from "../scripts/representative-inventory.mjs";
import { EDITORIAL_TEXT_CORPUS } from "../src/editorial-corpus";
import { quality } from "../src/content";
import { normalize } from "../src/security";
const review = JSON.parse(
  readFileSync(
    new URL("../content/launch-review.json", import.meta.url),
    "utf8",
  ),
);
test("representative fixture preserves real inventory distribution with no duplicate current candidate", () => {
  for (const unprimed of [false, true]) {
    const rows = representativeInventory(
      review,
      EDITORIAL_TEXT_CORPUS[0],
      unprimed,
    );
    assert.deepEqual(rows.distribution, {
      approved: 84,
      cancelled: 14,
      published: 1,
    });
    assert.equal(rows.histories.length, 98);
    assert.equal(
      rows.histories.filter((h) => h.status !== "cancelled").length,
      84,
    );
    assert.ok(
      !rows.histories.some(
        (h) => normalize(h.text) === normalize(rows.candidate.text),
      ),
    );
    assert.equal(
      quality(
        rows.candidate.text,
        rows.histories
          .filter((h) => h.status !== "cancelled")
          .map((h) => h.text),
        rows.candidate.category,
      ).pass,
      true,
    );
  }
});
test("unprimed exact-input variants retain normalized comparisons and ordinary quality results", () => {
  const known = representativeInventory(review, EDITORIAL_TEXT_CORPUS[0]),
    unknown = representativeInventory(review, EDITORIAL_TEXT_CORPUS[0], true);
  assert.equal(
    normalize(known.candidate.text),
    normalize(unknown.candidate.text),
  );
  assert.notEqual(known.candidate.text, unknown.candidate.text);
  for (let i = 0; i < 98; i++)
    assert.equal(
      normalize(known.histories[i].text),
      normalize(unknown.histories[i].text),
    );
  assert.ok(
    unknown.histories
      .filter((h) => h.status !== "cancelled")
      .every((h) => !EDITORIAL_TEXT_CORPUS.includes(h.text)),
  );
  assert.deepEqual(
    quality(
      known.candidate.text,
      known.histories
        .filter((h) => h.status !== "cancelled")
        .map((h) => h.text),
      known.candidate.category,
    ),
    quality(
      unknown.candidate.text,
      unknown.histories
        .filter((h) => h.status !== "cancelled")
        .map((h) => h.text),
      unknown.candidate.category,
    ),
  );
});
test("invalid representative source or promotional first candidate fails before any resource is created", () => {
  assert.throws(() =>
    representativeInventory({ ...review, items: [] }, EDITORIAL_TEXT_CORPUS[0]),
  );
  assert.throws(() =>
    representativeInventory(
      { ...review, cleared_inventory_order: [] },
      EDITORIAL_TEXT_CORPUS[0],
    ),
  );
  const bad = structuredClone(review);
  bad.items.find(
    (r: any) => r.id === bad.cleared_inventory_order[0],
  ).campaign_link = "https://example.invalid";
  assert.throws(() => representativeInventory(bad, EDITORIAL_TEXT_CORPUS[0]));
});
