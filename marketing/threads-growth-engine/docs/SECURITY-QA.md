> Growth 2.0 update (December 2): ADR-002 supersedes paid generation/R2/7-post assumptions below. Current operation uses zero-cost guards, static media, 3/day (max5), account-bound approvals and versioned exchange. See SETUP.md, FREE-OPERATIONS.md and GROWTH2-ACCEPTANCE.md. The retained text records v1 behavior/evidence where explicitly historical.

# Security and QA review

Scope: only `marketing/threads-growth-engine/`. No changes to the iOS app, signing, subscriptions, release configuration, production privacy logic, Supabase customer data, root release gate or existing CI workflows. No live credentials, paid API calls, public Threads posts or remote scheduler deployment occurred.

## Roles actually used

Root served as coordinator/backend implementer and integrated the final source/tests/docs. Named CTO (gpt-6-astra, low) performed the architecture gate and subsequent independent read-only security/correctness reviews; that agent wrote no implementation. Named engineering_lead (gpt-6.1-sol, medium) implemented the bounded public/content/seed scope, then that same thread performed focused QA under the QA role instructions, as permitted by the repository's two-child-thread workflow. That QA thread is not claimed to be an independent reviewer. No nested agents were used. Root authored the disabled policy implementation after the CTO amendment gate.

## Independent findings addressed

- Emergency pause could be lost through whole-settings overwrites: settings now atomically patch only intended JSON fields; weekly learning patches only mix. Regression covers pause with learning/config changes.
- Stale publishers could save obsolete containers: edits clear leases; revision/state/owner/expiry fence container saves; errors cannot overwrite edited jobs. Active lease edits are blocked.
- Stale-tab approvals could approve unseen edits: dashboard sends displayed revision; server checks it and uses exact-field conditional updates, checks affected rows and returns409 conflicts.
- Arbitrary model selection invalidated rates: model must match the priced deployment model; atomic reservations consult current pause and budget, preserve unknown costs, enforce daily/monthly caps.
- Encoded media could fall through to assets: public assets use an exact allowlist; actual local Worker encoded-path probes were denied.
- Acquisition SQL placeholder count fixed and successful/suppressed imports tested; edited App Store links now update promotion accounting.
- Lost irreversible state writes could orphan jobs: preserve publishing lease on storage failure; null or expired publishing leases recover to blocked ambiguity.
- Spacing restriction no longer burns failure retries; directly defers to the next eligible time.
- Retention now runs before pause/provider failures.
- Carousels now create/probe at most one child per tick, with durable progress; tested20-image flow without timeouts or sleeps.
- Missing insight actions remain unavailable, never learned as zeros. Primary score requires all base metrics.
- Autonomous policy slots reject yesterday's reservations; policy/revision binding, critic failure/rejection and concurrent cap tests pass. Generation respects its lease work budget.

Final independent disposition: accepted for **disabled local preparation and PR review**, with no outstanding blocking findings from reviewed fixes. No approval to merge/deploy/enable live or autonomous content was granted by the reviewer.

## Executed evidence

- `npm run check`: TypeScript passes; **58/58 tests pass**, zero skipped. Actual SQLite migrations plus mocked official HTTP providers cover rules/candidates, all98 drafts, DST, retry/queue transitions, claims, crash/ambiguity/reconciliation, credential absence/expiry/encryption/OAuth/refresh, approvals/edits/links, media/carousel, insights/replies/reporting, strategy smoothing, campaign attribution, policy revoke/midnight/cap, pause and API authentication.
- `npm audit`: zero reported vulnerabilities after pinning dev-only transitive `ws` to8.23.1. Wrangler/Miniflare's previous8.21 dependency matched [GHSA-37g9-w4hg-h9qr](https://github.com/websockets/ws/security/advisories/GHSA-37g9-w4hg-h9qr); patched override avoids downgrading the Worker toolchain. No runtime application dependency was added.
- Actual Wrangler local D1 migration and seed import succeed. Seed double-import remains98 unapproved drafts and six registered hash-verified assets.
- Real Worker:25 targeted HTTP checks; real Chrome: all7 screens at desktop/mobile (14 combinations), zero runtime exceptions/CSP errors; actual scheduled callback succeeds while paused. Full evidence and limits: [QA results](QA-RESULTS.md).
- Local deployment bundle dry-run succeeds; no remote deployment was executed. Evidence/screenshots contain only synthetic marketing material and empty real account states, never invented growth metrics or credentials.

## Security boundaries and residual risks

Single-owner bearer authorization has no multi-user roles. Keep the token strong, transport HTTPS and deployment access controlled; optional provider Access can add an outer gate. Tokens are AES-GCM ciphertext in D1 with account-bound associated data and external encryption key. Rotation requires reconnect or deliberate re-encryption. OAuth code/query logging must be disabled at provider/log-drain level before production. Dashboard text is escaped and scripts obey CSP; owner-authorized manual exports still contain public comment text and encrypted tokens, so protect backups.

No distributed service can guarantee exactly-once publication across Meta and D1. Unknown final outcomes block rather than retry. Pause cannot recall a request already sent. Additional AI critique is a filter, not a guarantee of factual correctness; automatic policy is separately owner-controlled and disabled. Approved marketing media are intentionally shareable if enabled, never customer photos. Previously public GitHub marketing assets and approved Club Run provenance do not authorize exposing a private bucket.

Real Meta app registration, tester/advanced-access permission review, OAuth token/grant behavior, text/image/carousel ingestion, final publish/permalink and real insights must be tested with owner authorization. Real runtime model quality, supported IDs and verified prices require that provider account. Apple acquisition uses authorized manually imported aggregate exports; there is no automatic App Store Connect connector, app tracking SDK or install estimation. Trial/subscription attribution remains unavailable unless a legitimate report supplies it. Owner must approve content/policy, billing/credentials and production activation; existing iOS release acceptance does not apply to this marketing feature.

## December 3 free REVIEW follow-up

Independent configured CTO inspected the plan-evidence guard, resource bootstrap, full-calendar acceptance and OAuth-start correction; no remaining must-fix findings. QA performed29/29 remote read-only HTTP checks using verified TLS; all98 unapproved drafts and six exact approved image hashes passed. Root exercised emergency pause idempotently and verified missing Meta configuration503. TypeScript and92 tests pass, retaining the original58; npm audit zero vulnerabilities. See [remote evidence](CLOUD-REVIEW-ACCEPTANCE.md) and retained benchmarks for actual measured boundaries. This does not certify Meta consent, real publication, Dot access or live-load CPU.
