import ts from "typescript";
export function parseWranglerConfig(text) {
  const parsed = ts.parseConfigFileTextToJson("wrangler.jsonc", text);
  if (parsed.error) throw Error("Invalid Wrangler JSONC");
  return parsed.config;
}
export function certifyFreeSubscriptions(response) {
  if (!response || response.success !== true || !Array.isArray(response.result))
    throw Error("Missing structured subscription evidence");
  const info = response.result_info;
  if (
    info &&
    (info.total_pages > 1 ||
      (info.total_count !== undefined &&
        info.total_count !== response.result.length))
  )
    throw Error("Subscription pagination incomplete");
  const active = response.result.filter(
    (s) => !["Cancelled", "Expired", "Failed"].includes(s.state),
  );
  // Deliberately narrow: unknown/empty responses are not proof that billing is disabled.
  const free = active.find(
    (s) =>
      s.price === 0 &&
      s.rate_plan?.id === "free" &&
      s.rate_plan?.public_name === "Workers Free" &&
      s.rate_plan?.is_contract !== true,
  );
  if (
    !free ||
    active.some((s) => s !== free && /worker|r2/i.test(JSON.stringify(s)))
  )
    throw Error("Workers Free not positively certified; no mutation permitted");
  return {
    id: free.id,
    ratePlan: "free",
    price: 0,
    source: "account subscriptions",
    complete: true,
  };
}
export function assertDedicatedConfig(config, accountId) {
  if (
    config.name !== "vail-threads-growth-review" ||
    (config.account_id && config.account_id !== accountId) ||
    config.d1_databases?.length !== 1 ||
    config.d1_databases[0].binding !== "DB" ||
    !["growth", "vail-threads-growth-review"].includes(
      config.d1_databases[0].database_name,
    ) ||
    config.r2_buckets ||
    config.queues ||
    config.durable_objects ||
    config.vars.ZERO_COST !== "true" ||
    config.vars.MODE !== "REVIEW" ||
    config.vars.LIVE_PUBLISHING !== "false" ||
    config.vars.AI_ENABLED !== "false"
  )
    throw Error(
      "Dedicated free REVIEW resource identity/configuration mismatch",
    );
}
export function assertExistingReview(settings, record, accountId, databaseId) {
  if (
    !record ||
    record.accountId !== accountId ||
    record.databaseId !== databaseId ||
    record.worker !== "vail-threads-growth-review"
  )
    throw Error("Existing resource ownership not established");
  const vars = Object.fromEntries(
    (settings.bindings || [])
      .filter((b) => b.type === "plain_text")
      .map((b) => [b.name, b.text]),
  );
  if (
    vars.MODE !== "REVIEW" ||
    vars.LIVE_PUBLISHING !== "false" ||
    vars.ZERO_COST !== "true"
  )
    throw Error("Existing Worker is not the isolated zero-cost REVIEW service");
}
