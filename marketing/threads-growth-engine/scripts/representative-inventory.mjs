// Pure synthetic-fixture inputs. No provider, database, credentials, or approval decisions.
export function representativeInventory(review, intro, unprimed = false) {
  const id = review?.cleared_inventory_order?.[0];
  const candidate = review?.items?.find((r) => r.id === id);
  if (
    review?.items?.length !== 98 ||
    review.cleared_inventory_order.length !== 84 ||
    !candidate?.editorially_cleared ||
    candidate.campaign_link
  )
    throw Error("Reviewed representative inventory missing");
  const change = (text) => (unprimed ? text.toLowerCase() : text);
  const histories = review.items
    .filter((r) => r.id !== id)
    .map((r) => ({
      text: change(r.editorially_cleared ? r.final_text : r.original_text),
      category: r.category,
      status: r.editorially_cleared ? "approved" : "cancelled",
    }));
  histories.push({
    text: change(intro),
    category: "everyday",
    status: "published",
  });
  const result = {
    candidate: {
      text: change(candidate.final_text),
      category: candidate.category,
    },
    histories,
  };
  const distribution = { approved: 1, cancelled: 0, published: 0 };
  for (const h of histories) {
    distribution[h.status]++;
    if (typeof h.text !== "string") throw Error("Invalid representative text");
  }
  if (
    histories.length !== 98 ||
    distribution.approved !== 84 ||
    distribution.cancelled !== 14 ||
    distribution.published !== 1 ||
    histories.some((h) => h.text === result.candidate.text) ||
    new Set([...histories.map((h) => h.text), result.candidate.text]).size !==
      99
  )
    throw Error("Representative population mismatch");
  return { ...result, distribution };
}
