// Private strategy consumer. There is deliberately no network, Worker or D1 binding here.
import { readFileSync } from "node:fs";
import { validatePackage, type DraftPackage } from "../src/exchange";
const variants = {
  question: [
    "Which do you notice first in a photo of a new car, the shiny paint or the house number in the window behind it?",
    "question",
  ],
  scenario: [
    "The buyer wanted to see the chair. The school timetable on the wall behind it was an unexpected extra.",
    "story",
  ],
  tip: [
    "Zoom in on the corners of a travel photo before sharing. A luggage tag can be easier to read than you think.",
    "everyday",
  ],
  checklist: [
    "Before sharing, check the photo, review the edits and choose what to do with location data. Which step would you check twice?",
    "everyday",
  ],
} as const;
const { focus, slot, timestamp } = JSON.parse(readFileSync(0, "utf8"));
if (
  typeof focus !== "string" ||
  !Object.hasOwn(variants, focus) ||
  typeof slot !== "string" ||
  !/^\d{4}-\d{2}-\d{2}\/(monthly|weekly)(-manual)?$/.test(slot) ||
  new Date(timestamp).toISOString() !== timestamp
)
  throw Error("Invalid private strategy");
const id = "studio-v2-" + slot.replace("/", "-");
const initial = Object.keys(variants) as (keyof typeof variants)[];
const order = [...initial].sort(
  (a, b) => Number(b === focus) - Number(a === focus),
);
// An export checklist preference selects a matched pair instead of mixing hooks.
// Exposure remains unassigned. Both candidates are unreviewed and use the same CTA.
const selected =
  focus === "checklist" ? ([focus, focus] as const) : order.slice(0, 2);
const plan: DraftPackage = {
  version: 1,
  package_id: id,
  created_at: timestamp,
  strategy_version: "studio-2",
  source: { kind: "repository", author: "Studio Director", reference: slot },
  destination_account_id: null,
  drafts: selected.map((format, i) => {
    const [copy, category] = variants[format];
    const text =
      focus === "checklist" && i === 1
        ? "Look at the address on the parcel, zoom in on the covered label and review the location setting before exporting. Which step would you check twice?"
        : copy;
    return {
      id: id + "-" + format + "-" + i,
      text,
      original_text: text,
      category,
      feature_refs: [],
      media: [],
      scheduled_at: new Date(
        Date.parse(timestamp) + (i + 1) * 86400000,
      ).toISOString(),
      topic:
        focus === "checklist" ? "Review before export" : "Background details",
      hook: text,
      hook_type: format,
      style: "Conversation",
      audience: "People sharing photos",
      campaign_link: null,
      quality: {
        notes: ["Private candidate, scheduling is illustrative only"],
      },
      approval_state: "unreviewed",
    };
  }),
};
console.log(
  JSON.stringify({
    initial: initial.slice(0, 2),
    selected,
    plan: validatePackage(plan),
  }),
);
