# Growth 2.0 setup — zero-cost REVIEW

ADR-002 supersedes the earlier paid-model/R2 deployment assumptions. Keep the existing service and original regression suite. No paid plan, paid API, checkout, R2 subscription or new domain is part of this setup.

## Local

From `marketing/threads-growth-engine`:

```sh
npm ci
node scripts/local-setup.mjs
npm run migrate:local
npm run seed --silent > seed.local.sql
npx wrangler d1 execute DB --local --file seed.local.sql
npm run check
npm run dev
```

Existing `.dev.vars` is preserved. `ZERO_COST=true` is the production/default profile even when absent; paid adapters and critic are blocked. Read the ignored local ADMIN_TOKEN to connect the dashboard; never paste credentials into chat. Local requests use actual D1 and reviewed assets. Original seed remains unassigned/unapproved; elapsed draft dates do not publish or burst. Settings provides a reviewed launch-date preview and rebase after an actual account is confirmed. Default3/day; explicit max5.

## Free cloud preparation and deployment

The [secured REVIEW environment](CLOUD-REVIEW-ACCEPTANCE.md) is deployed. Open it using `npm run dashboard:open` on this Mac; paste the locally copied token into Connect workspace. No token is printed or placed in the URL.

`node scripts/cloud-review.mjs` produces a local bundle dry-run. Restricted reauthorization, if needed:

```sh
WRANGLER_SEND_METRICS=false npx wrangler login --browser=true --scopes account:read user:read workers:write workers_scripts:write d1:write
```

Wrangler manages offline refresh automatically. No billing-write access. Set `CLOUDFLARE_ACCOUNT_ID=38fb0d48cb0beef413083f534b7cf090` for the Veil account. `node scripts/cloud-review.mjs --execute` reads official Wrangler auth in process memory, requires recognized Free subscription evidence or a recent exact-account owner dashboard attestation, and provisions only the dedicated REVIEW Worker/D1. Existing ownership records must match; existing live/nonzero-cost services are rejected. The attestation schema and actual evidence provenance are documented in [acceptance](CLOUD-REVIEW-ACCEPTANCE.md). Never fabricate an attestation; it records an actual owner observation and expires after24h. Explicit paid-plan evidence cannot be overridden. A new clone needs the securely retained ignored resource ownership record before modifying existing resources.

Initial bootstrap seeds98 unapproved drafts and verifies the entire paginated dataset; use deliberate migrations/normal deploy for an already-operated queue, not initial bootstrap as a content replacement tool. The seed contains no unsupported SQL transaction statements: D1 remote file imports handle rollback. `npm run metrics:remote` reads actual free provider CPU/error metrics without enabling logs or paid monitoring.

The initial credential-less deploy fails closed until ADMIN_TOKEN and TOKEN_ENCRYPTION_KEY are installed. No metadata/token is exposed while unauthenticated. Native application/Supabase credentials must never be copied here. Inspect actual free-plan/headroom evidence before declaring remote acceptance; stop rather than create charges. Public static assets are restricted to the explicit allowlist; reviewed media previews require the bearer and Meta delivery requires signed digest/expiry plus live gates. No R2 binding or separate image-hosting signup exists.

## Dot and account connection

Read [Dot operations](DOT-OPERATIONS.md), paste [Dot instructions](DOT-INSTRUCTIONS.md) into the owner's existing Dot, and use [integration](DOT-INTEGRATION.md). Official GitHub capability is documented, but this owner's Dot connection and saved schedules are not verified. File/Markdown exchange works without them. Never put dashboard tokens or OAuth secrets in public GitHub files. Imported packages remain unapproved and generation/account-fenced.

Read [Meta connection](META-CONNECTION.md). The existing football Threads account is retained. The official callback records an encrypted pending identity for explicit review; it does not activate or publish. Public notices are prepared at `/privacy` and `/data-deletion` for owner review before Meta setup. Actual account ID/read-only API acceptance remains unconnected until owner login/permissions are available.

Only after real cloud/API acceptance does the owner approve the exact first post/account/time/link and separately enable live gates. Previously approved product direction and merge authorization do not approve public posting. No paid critic path is used. Human-reviewed queued content can run unattended; when no eligible content remains, stop rather than generate filler. Any future bounded automatic approval of reviewed zero-cost content requires its own versioned consent.
