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

// A specific, recent owner observation is evidence; this is never an unverified-plan bypass.
export function certifyPlanEvidence(
  response,
  attestation,
  accountId,
  now = Date.now(),
) {
  try {
    return certifyFreeSubscriptions(response);
  } catch (error) {
    if (
      response?.success === true &&
      Array.isArray(response.result) &&
      response.result.some((s) => {
        const p = s.rate_plan || {};
        return (
          /workers\s+(paid|standard|unbound|bundled|enterprise)/i.test(
            p.public_name || "",
          ) ||
          /^workers[_-](?!free(?:$|[_-]))/i.test(p.id || "") ||
          (p.scope === "workers" &&
            p.id &&
            !["free", "workers_free"].includes(p.id))
        );
      })
    )
      throw error;
  }
  const keys = [
    "version",
    "accountId",
    "plan",
    "location",
    "observedAt",
    "owner",
    "reference",
    "scope",
  ];
  if (
    !attestation ||
    Object.keys(attestation).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(attestation, k)) ||
    attestation.version !== 1 ||
    attestation.accountId !== accountId ||
    attestation.plan !== "Workers Free" ||
    attestation.location !== "Workers & Pages → Plans" ||
    attestation.scope !== "vail-threads-growth-review" ||
    typeof attestation.owner !== "string" ||
    !attestation.owner.trim() ||
    typeof attestation.reference !== "string" ||
    attestation.reference.trim().length < 15
  )
    throw Error(
      "Missing or mismatched owner dashboard evidence; no mutation permitted",
    );
  const time = Date.parse(attestation.observedAt);
  if (!Number.isFinite(time) || time > now || now - time > 86400000)
    throw Error("Owner dashboard evidence expired or invalid");
  return {
    ratePlan: "free",
    price: 0,
    source: "owner-attested dashboard evidence",
    accountId,
    observedAt: attestation.observedAt,
    owner: attestation.owner,
    reference: attestation.reference,
    scope: attestation.scope,
    apiVerified: false,
  };
}

// Read-only evidence captured from the authenticated official account UI; never a plan mutation.
export function certifyDashboardPlanEvidence(
  evidence,
  accountId,
  now = Date.now(),
) {
  const expected =
    "https://dash.cloudflare.com/" + accountId + "/workers/plans";
  if (
    evidence?.version !== 1 ||
    evidence.accountId !== accountId ||
    evidence.url !== expected ||
    evidence.source !== "authenticated official Cloudflare dashboard" ||
    evidence.plan !== "Workers Free" ||
    evidence.price !== 0 ||
    evidence.current !== true ||
    !/^[a-f0-9]{64}$/.test(evidence.documentSha256 || "") ||
    evidence.excerpt !==
      "Workers plans\nFree\n$0\nFor personal use and simple applications\nCurrent plan" ||
    !Number.isFinite(Date.parse(evidence.observedAt)) ||
    Date.parse(evidence.observedAt) > now ||
    now - Date.parse(evidence.observedAt) > 3600000
  )
    throw Error(
      "Missing, stale or mismatched authenticated dashboard plan evidence",
    );
  return {
    ratePlan: "free",
    price: 0,
    source: evidence.source,
    accountId,
    observedAt: evidence.observedAt,
    apiVerified: false,
    documentSha256: evidence.documentSha256,
  };
}
