import type { Card } from "./experiments";
export const targets = {
  "Relatable humor": 35,
  Lifestyle: 25,
  "Product demo": 20,
  Education: 10,
  Unconventional: 10,
};
export type Mix = keyof typeof targets;
export function editorial(index: number): Mix {
  const pos = index % 20;
  if ([2, 6, 11, 18].includes(pos)) return "Product demo";
  if ([3, 16].includes(pos)) return "Unconventional";
  if ([8, 14].includes(pos)) return "Education";
  if ([1, 5, 9, 13, 17].includes(pos)) return "Lifestyle";
  return "Relatable humor";
}
export function mixFor(cards: Card[]) {
  return Object.entries(targets).map(([name, target]) => ({
    name,
    target,
    actual: cards.length
      ? Math.round(
          (1000 * cards.filter((c) => c.mix === name).length) / cards.length,
        ) / 10
      : null,
  }));
}
// Fixed facts paired with the right scene. The model never supplies product instructions.
export const demos: Record<string, string> = {
  pup: "the dog has an agent. the agent has a phone number.\nIn Veil, draw a rectangle over the tag, pick Solid and check the saved copy.",
  maps: "postcard version of this sunset? open Metadata in Veil, choose Remove metadata and share the edited copy.",
  tickets:
    "give the barcode the night off. in Veil, cover the whole code with a Solid rectangle and review the edges before sharing.",
  preview:
    "a small mercy for everyone in the email chain. add a custom text watermark in Veil, type “PROOF 03” and move it onto the photo.",
  gift: "the box gets a reveal. the address gets a rectangle.\nIn Veil, draw a manual selection over the label and switch the effect to Solid.",
  lanyard:
    "a conference badge is a tiny personal billboard. brush over the details in Veil, use Solid, then zoom in for gaps.",
  receipt:
    "selling the desk? open the photo in Veil, cover the shipping label with a manual rectangle and check it before saving.",
  studio:
    "send the proof with a name tag. in Veil, add a text watermark and adjust its size and placement before sharing.",
  cabin:
    "keep the cabin a little mysterious. choose Remove metadata in Veil before saving a copy, then check what’s visible in the shot.",
  check:
    "the last digit is doing a lot of work. in Veil, zoom in, brush over the edge and review the Solid cover before saving.",
  eyes: "group shot roll call. in Veil, review the detected faces, cover anyone it missed manually and check the copy before sharing.",
  board:
    "the meeting ended. the whiteboard is still presenting. draw a manual rectangle over it in Veil and switch to Solid.",
};
// Keep surprise posts visually and verbally distinct from conventional tips.
export const odd: Record<string, string> = {
  lamp: "ESTATE SALE\n1 lamp, excellent condition\n1 chair currently employed as a closet",
  chrome:
    "casting call: one shiny bumper. must be willing to play the photographer, the driveway and half a garage.",
  cake: "minutes from the birthday summit\n1. candles lit\n2. camera opened facing the wrong way\n3. candles relit",
  snow: "review: ski goggles\nwind protection 10/10\nability to photograph the entire ski lift without consent 11/10",
  tabs: "a moment of silence for the browser tab that just made its debut in the company Slack.",
  blink:
    "breaking: local group photo achieves full attendance. eyes still negotiating.",
  pasta:
    "a little poem about restaurant photography\n\nthe light was warm\nthe pasta was too\nonce",
  calendar:
    "best supporting actor in a screenshot goes to: a calendar reminder for a meeting that could have been an email.",
  wifi: "kitchen tour, director’s commentary: at this point the fridge decides to announce the Wi-Fi password.",
  fitness:
    "route recap\nfirst mile: ambitious\nsecond mile: philosophical\nlast mile: looking for the car",
};
