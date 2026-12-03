# Growth 2.0 setup — zero-cost REVIEW

ADR-002 supersedes the earlier paid-model/R2 deployment assumptions. Keep the existing service and original regression suite. No paid plan, paid API, checkout, R2 subscription or new domain is part of this setup.

## Local

From `marketing/threads-growth-engine`:

```sh
npm ci
node scripts/local-setup.mjs
npm run migrate:local
npm run seed --silent > seed.local.sql
npx wrangler d1 execute growth --local --file seed.local.sql
npm run check
npm run dev
```

Existing `.dev.vars` is preserved. `ZERO_COST=true` is the production/default profile even when absent; paid adapters and critic are blocked. Read the ignored local ADMIN_TOKEN to connect the dashboard; never paste credentials into chat. Local requests use actual D1 and reviewed assets. Original seed remains unassigned/unapproved; elapsed draft dates do not publish or burst. Settings provides a reviewed launch-date preview and rebase after an actual account is confirmed. Default3/day; explicit max5.

## Free cloud preparation and deployment

`node scripts/cloud-review.mjs` produces a local bundle dry-run. No external credentials are currently available; remote acceptance cannot be claimed. The exact owner action is official Cloudflare browser authorization via `npx wrangler login`. Use an existing Free account; do not enter a payment method, activate R2 or upgrade Workers.

After authentication, `node scripts/cloud-review.mjs --execute` reads the supported Wrangler token into process memory, checks accessible account subscriptions through public REST, refuses ambiguous/paid plan evidence, and creates only dedicated `vail-threads-growth-review` Worker/D1 resources. If several accounts exist, select the intended free account ID. It seeds the database, uses supported secret commands through stdin, deploys REVIEW with live/AI disabled, and performs remote state/authentication acceptance. Script provisioning/remote CPU has not been demonstrated while logged out. Production readiness still requires actual provider CPU/quota metrics on that account; local sampling is not a substitute.

The initial credential-less deploy fails closed until ADMIN_TOKEN and TOKEN_ENCRYPTION_KEY are installed. No metadata/token is exposed while unauthenticated. Native application/Supabase credentials must never be copied here. Inspect actual free-plan/headroom evidence before declaring remote acceptance; stop rather than create charges. Public static assets are restricted to the explicit allowlist; reviewed media previews require the bearer and Meta delivery requires signed digest/expiry plus live gates. No R2 binding or separate image-hosting signup exists.

## Dot and account connection

Read [Dot operations](DOT-OPERATIONS.md), paste [Dot instructions](DOT-INSTRUCTIONS.md) into the owner's existing Dot, and use [integration](DOT-INTEGRATION.md). Official GitHub capability is documented, but this owner's Dot connection and saved schedules are not verified. File/Markdown exchange works without them. Never put dashboard tokens or OAuth secrets in public GitHub files. Imported packages remain unapproved and generation/account-fenced.

Read [Meta connection](META-CONNECTION.md). The existing football Threads account is retained. The official callback records an encrypted pending identity for explicit review; it does not activate or publish. Public notices are prepared at `/privacy` and `/data-deletion` for owner review before Meta setup. Actual account ID/read-only API acceptance remains unconnected until owner login/permissions are available.

Only after real cloud/API acceptance does the owner approve the exact first post/account/time/link and separately enable live gates. Previously approved product direction and merge authorization do not approve public posting. No paid critic path is used. Human-reviewed queued content can run unattended; when no eligible content remains, stop rather than generate filler. Any future bounded automatic approval of reviewed zero-cost content requires its own versioned consent.
