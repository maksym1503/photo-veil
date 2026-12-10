# ADR-005: isolated free runner feasibility; no production adoption

December 5, 2026. CTO decision: conduct a bounded synthetic-only feasibility test. Production remains paused REVIEW. ADR-001 through ADR-004 still govern the real publication system.

Seven retained remote measurement series have not established ordinary Workers Free compatibility for the complete final-publication invocation. The latest final text/image observations are 14.566/12.812 ms, above the 10 ms Worker limit. More identical retries, removing audit/meter accounting or treating missing telemetry as success are rejected.

Cloudflare documents SQLite-backed Durable Objects on Workers Free with 100,000 requests/day, 13,000 GB-s/day, 5 million row reads/day, 100,000 row writes/day and 5 GB storage. Exceeding Free allowances fails operations rather than authorizing an upgrade. Its Durable Object CPU table gives 30 seconds/request, but also references general Worker limits; these documents alone do not unambiguously resolve the plan-specific CPU distinction. Successful requests above 10 ms would not resolve it either, since ordinary Workers may permit occasional overruns.

Sources checked December 5, 2026:

- https://developers.cloudflare.com/durable-objects/platform/pricing/
- https://developers.cloudflare.com/durable-objects/platform/limits/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/durable-objects/observability/metrics-and-analytics/

The experiment uses a dedicated receipt-owned free Worker, SQLite DO namespace and D1. A skinny authenticated Worker invokes a fixed singleton through an internal binding. The object executes the existing publication tick against synthetic credentials and rejecting transport. D1 remains authoritative. No real credentials, production bindings, public publishing, cron, alarms, timers, KV-backed objects or paid subscriptions are involved. All original locks, leases, approvals, audit records, intent/acknowledgment boundaries and interruption behavior remain in the exercised code.

Measure the caller and object separately, including provider duration/request usage; retain unavailable dimensions explicitly. Cleanup must verify deletion of the class/namespace and object data, not merely the front Worker. Existing free-resource authorization covers this experiment. Before any production adoption, obtain unequivocal provider evidence for the applicable CPU allowance, resolve the owner's 10 ms requirement explicitly if necessary, extend monitoring to the actual executor, and independently review/test/measure the full path. Do not silently relabel earlier failures or raise the existing production monitor threshold. A synthetic pass cannot authorize LIVE or create a durable canary acceptance receipt.

First experiment (`DO-FEASIBILITY-1.json`): the real synthetic quota transaction returned HTTP 201 with committed proof. The next cold deployment returned only `version_propagating` through the bounded 90-second readiness window. The actual origin of the stale environment is not established by that error alone. Caller CPU was 0.882–1.453 ms; DO CPU and duration observations were unavailable. All three owned resources, including the namespace and its data through a deletion tombstone, were verified deleted.

CTO-approved correction: test one deployment, one fixed nonce and one fixed singleton for eight whitelisted phases. Authenticate each request and pass its validated phase in a request-local environment copy, retaining the fixture's transactional starting-state guard. Never mutate the actor environment. Retain all transition timestamps/proofs but report only the supported shared-version aggregate CPU scope; per-phase CPU is unavailable. This is warm/shared-version feasibility, not cold-start acceptance, and is a routing-test correction rather than rerunning a high CPU result toward green.

Corrected experiment (`DO-FEASIBILITY-2.json`): all eight synthetic quota/create/readiness/final-publication transitions completed with their committed D1 proofs under one version. Caller maximum sampled p99 was 0.997 ms with zero errors and final-probe bucket coverage. DO invocation CPU and duration remained unavailable after the bounded ingestion-readiness window. Do not substitute caller CPU for executor CPU or infer zero duration. The namespace/data, Worker and D1 were all verified deleted. Production adoption remains unqualified. The free DO CPU entitlement ambiguity also remains unresolved; no threshold or plan was changed.
