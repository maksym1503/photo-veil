# Deployed free REVIEW environment — December 3, 2026

Dashboard: https://vail-threads-growth-review.veil-38f.workers.dev

This is a real HTTPS deployment in the owner's **Veil** Cloudflare account, not a local simulation. It is paused REVIEW with live posting and runtime AI disabled. Meta is unconnected; no public Threads post has been made.

## Plan evidence and authorization

The owner personally checked Workers & Pages → Workers plans **Free ($0), Current plan**, and Observability → Plans **Free ($0), Current plan**, then authorized this guarded deployment. Account subscriptions REST returns403 with restricted OAuth. The CLI exposes billing-write rather than a billing-read scope; billing-write was deliberately excluded. Plan provenance is therefore **account-bound owner dashboard attestation**, not API-verified billing evidence. The guard checks exact account/product/scope, an observation within24h, no future timestamp, and rejects conflicting explicit paid Workers evidence regardless of reported price. No checkout, billing endpoint, plan activation, R2 or paid service was used.

Restricted OAuth scopes: `account:read user:read workers:write workers_scripts:write d1:write`, plus Wrangler-managed offline refresh. Official Wrangler stores credentials; none is committed or printed. Local ignored `.wrangler/free-plan-attestation.json` records the real owner observation, not a fabricated account response. New deployment attempts require fresh qualifying evidence once it expires.

## Actual deployment acceptance

- Dedicated Worker `vail-threads-growth-review`; dedicated D1 UUID `75a15acb-aff2-4730-8919-af657e7d8008`; no native application/Supabase resource access.
- Four remote migrations passed. Initial104-query seed imported98 drafts plus6 reviewed media records:98 rows read,600 rows written,372736-byte database. D1 remote imports reject explicit BEGIN/COMMIT; seed now relies on supported file-import atomic rollback. INSERT OR IGNORE preserves existing content.
- Worker startup2ms;112.18KiB code upload,29.73KiB gzip. Eleven static files uploaded. Free workers.dev hostname reused; no domain purchase or subdomain registration.
- Two secrets installed using supported `wrangler secret put` stdin: ADMIN_TOKEN and TOKEN_ENCRYPTION_KEY. No Meta/AI secrets were configured.
- Public origin and OAuth callback are the deployed HTTPS host, not localhost. Scheduler configured `*/5 * * * *` (288/day). Cloudflare GraphQL recorded an actual `eventType=cron` invocation at14:25:04UTC, status success,0errors/0subrequests,5.306ms CPU. This proves a real cloud scheduled callback ran; manual tick results are recorded separately.
- Remote authenticated state succeeds; unauthenticated API returns401. All98 posts checked across generation-pinned pages: draft, no approval hash, no remote publication ID. No autonomous approval policy; live and AI disabled; paused true.

## Measurements and limits

Remote QA passed29/29 read-only checks, including all six image bytes/digests and encoded-path authentication boundaries. An idempotent emergency-pause request returned200/paused=true; missing Meta app credentials returned503 before OAuth start. TypeScript and92 tests pass; independent CTO security review found no remaining must-fix issue.

See `content/benchmarks/remote-review.json` for actual provider telemetry and remote workload measurements. Provider GraphQL `workersInvocationsAdaptive` supplies CPU microseconds; HTTP elapsed times are separately labeled wall time. This is sampled telemetry, not a guarantee of every future workload. Connected Meta OAuth/publication/insights and external-content imports needing a verified account remain untested against real providers. Never extrapolate this REVIEW measurement into verified live publication performance.

Free account limits checked against official documentation:100000 requests/day;10ms CPU per HTTP or cron invocation;50 subrequests;D1 5million rows read/day,100000 rows written/day,500MB/database and5GB/account. One dedicated DB and one cron fit free resource-count limits. No billing enabled; quota exhaustion stops work rather than upgrades. Application `usage_daily` observations exclude other services and final metering-write reads. They are not a provider invoice.

Reproduce the70-request paused REVIEW workload using `node scripts/benchmark-remote-review.mjs`, then query provider CPU after telemetry ingestion. Its elapsed times measure wall time only.

Actual sampled REVIEW telemetry includes a highest reported p99 CPU8.71ms and0execution errors. The first recorded real cron used5.306ms. Account-wide daily analytics at14:23UTC reported180requests,30807D1rows read and875written; these are timestamped observations, not a projection. Database metadata confirms372736bytes. Later provider totals and exact measurement times are in the retained JSON. The remote benchmark now also checks each tick response body for paused=true/no error instead of equating HTTP200 with successful scheduler work.

Read-only telemetry: `npm run metrics:remote`. It uses official Wrangler OAuth in process memory and saves ignored sanitized metrics. No logging service or paid monitoring is activated.

## Founder access and remaining connection

On this Mac, run `npm run dashboard:open` from the marketing directory. It opens the exact REVIEW dashboard and copies the existing local admin token to the clipboard without printing it or placing it in a URL. Choose **Connect workspace**, then paste. The dashboard retains it only in page memory. The credential source remains ignored `.dev.vars`; do not commit or send it in chat.

[Meta connection](META-CONNECTION.md) has the exact redirect/notices/scopes and copy-ready first-post proposal. Meta login/app credentials/tester consent and actual returned account identity need owner participation. No football post/profile changes, approval, launch rebase, public media delivery or publication is authorized by this deployment.
