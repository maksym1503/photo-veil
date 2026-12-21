export function representativeInventory(
  review: any,
  intro: string,
  unprimed?: boolean,
): {
  candidate: { text: string; category: string };
  histories: {
    text: string;
    category: string;
    status: "approved" | "cancelled" | "published";
  }[];
  distribution: { approved: number; cancelled: number; published: number };
};
