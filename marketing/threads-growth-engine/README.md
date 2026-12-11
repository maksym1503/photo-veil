> Prepared execution (2026-12-11, NOT LIVE): the TypeScript publisher has a tested GitHub Actions / Node24 adapter; unattended activation is blocked pending clarification of GitHub Actions usage terms. The workflow is disabled and the live switch is false; Cloudflare retains D1, dashboard, OAuth and static assets with no publishing cron. Three reviewed posts/day, at most one App Store link/day. See [current operations](docs/RUNBOOK.md). Historical Worker canary/DO benchmarks are not launch requirements or active dependencies. Paid AI remains disabled.

# Vail Growth Engine 2.0

The existing Worker/D1 publishing service now supports a **zero additional recurring cost** operating profile. Dot supplies research/copy/strategy through supported GitHub or JSON/Markdown exchange; Cloudflare executes the durable queue; Threads supplies official distribution/feedback. There is no assumed Dot invocation API. Paid generation/critic paths are blocked in this profile, including when keys are accidentally present.

Configuration defaults to **paused REVIEW**. The owner has authorized [controlled LIVE operation](docs/LIVE-OPERATIONS.md) for individually reviewed content, guarded by account verification, a measured publication canary, emergency pause and free-tier monitoring. The [secured dashboard](https://vail-threads-growth-review.veil-38f.workers.dev) shows actual runtime state. Historical [REVIEW acceptance](docs/CLOUD-REVIEW-ACCEPTANCE.md) remains retained. No paid AI, billing enrollment, R2 or paid monitoring is part of this deployment.

```sh
npm ci
node scripts/local-setup.mjs
npm run migrate:local
npm run seed --silent > seed.local.sql
npx wrangler d1 execute DB --local --file seed.local.sql
npm run check
npm run dev
```

Connect the local dashboard with ADMIN_TOKEN from ignored `.dev.vars`. It stays in page memory. Eight screens retain the original overview/calendar/studio/analytics/replies/strategy/settings and add Exchange. Original58 tests remain, supplemented with content/account/cost regressions. Real local Worker state, scheduled callbacks and actual browser checks are distinguished from mocked external providers in the evidence.

Default **3 posts/day**, explicit maximum5. The 98 existing drafts and six visual assets are retained; launch-date preview/rebase assigns unassigned drafts only after the actual Threads identity is reviewed and clears approvals. No seven-post automatic target or overdue burst. The account transition uses technology/photo-sharing topics gradually, maxone promotional link/day by default, no old football post deletion or profile change.

Imports have strict version/provenance/feature/media/schema checks, digest-based idempotency, account-generation fencing and an audit trail. They cannot carry approval/publication authority. Exports contain real aggregate measurements and disclose unavailable metrics/sample weakness. Dot recommendations remain advisory. Exact-revision/account approval, encrypted OAuth, ambiguity protection, safe retries, bounded carousel processing, 24/72h measurements, smoothing and emergency pause are retained.

Read [ADR-002](docs/ADR-002-DOT-HYBRID.md), [Dot instructions](docs/DOT-INSTRUCTIONS.md), [Dot operations](docs/DOT-OPERATIONS.md), [integration contract](docs/DOT-INTEGRATION.md), [free operations/benchmarks](docs/FREE-OPERATIONS.md), [Meta setup/first post](docs/META-CONNECTION.md), [security/QA](docs/SECURITY-QA.md), [runbook](docs/RUNBOOK.md), and [initial calendar](content/calendar.md). The static initial calendar is editorial source material; the reviewed launch plan supplies actual publication dates. No customer photos, app tracking or production customer data are involved.

Owner authorization already covers free REVIEW provisioning/deployment and merge after protected checks. Remaining unavoidable actions are account authentication/permissions, reviewing the actual Threads identity, and approving public activation/first post. Meta scopes/media ingestion/publication and Dot tasks still require actual account verification. The old paid-critic autonomous policy stays disabled; any future zero-cost automatic approval policy needs separate bounded owner consent. No native iOS, subscription, signing or CI/release workflow changes are included.
