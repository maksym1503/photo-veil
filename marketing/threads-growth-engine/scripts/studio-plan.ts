// Private strategy consumer. There is deliberately no network, Worker or D1 binding here.
import { readFileSync } from "node:fs";
import { validatePackage, type DraftPackage } from "../src/exchange";
const variants = {
  checklist: [
    "Before you share a birthday photo, check the guest list on the fridge, the envelope by the cake and the address on the box.",
    "everyday",
  ],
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
const id = "studio-" + slot.replace("/", "-");
const initial = Object.keys(variants) as (keyof typeof variants)[];
const order = [...initial].sort(
  (a, b) => Number(b === focus) - Number(a === focus),
);
const plan: DraftPackage = {
  version: 1,
  package_id: id,
  created_at: timestamp,
  strategy_version: "studio-1",
  source: { kind: "repository", author: "Studio Director", reference: slot },
  destination_account_id: null,
  drafts: order.slice(0, 2).map((format, i) => {
    const [text, category] = variants[format];
    return {
      id: id + "-" + format,
      text,
      original_text: text,
      category,
      feature_refs: [],
      media: [],
      scheduled_at: new Date(
        Date.parse(timestamp) + (i + 1) * 86400000,
      ).toISOString(),
      topic: "Background details",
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
    selected: order.slice(0, 2),
    plan: validatePackage(plan),
  }),
);
