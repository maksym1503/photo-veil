# Prepared execution: GitHub Actions (December 11, 2026)

**Not LIVE:** workflow disabled, `THREADS_PUBLISHING_ENABLED=false`, D1 emergency pause=true, Cloudflare cron empty. Provider permission for this production marketing runtime is unresolved under [GitHub Actions terms](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features#actions). Public-runner free pricing is verified; it does not establish permission for this use. Do not activate without resolving that issue.

The prepared publisher is `.github/workflows/threads-publisher.yml`, using Node24 on a standard public-repository Linux runner. It checks every15 minutes (07/22/37/52), processes only due, individually approved account-bound content, and obeys D1's 3/day, one-link/day and45-minute spacing fences. GitHub may delay runs; this is a target, not an exact-time SLA. Posts more than2hours overdue are marked missed, never burst-published. Scheduled public-repository workflows can be disabled by GitHub after60days without repository activity; review Actions availability when replenishing content.

The existing Worker remains REVIEW, its cron is empty, and `/api/tick` rejects execution. Its sole new private endpoint `/internal/runner-db` accepts bounded prepared statements against the existing isolated DB, authenticated with a separate random runner token. Native D1 batch transactions are preserved. No automatic replay of a failed database HTTP request. Node retains the existing publisher; Worker CPU/canary monitoring does not apply to Node. No DO/receipt/prewarming path is active. No migrations are added.

Secrets: `GROWTH_RUNNER_TOKEN` in both Worker and GitHub, and existing `TOKEN_ENCRYPTION_KEY` in GitHub; Meta App Secret stays in the Worker. Only schedule/workflow_dispatch runs receive secrets, never PR tests. `THREADS_PUBLISHING_ENABLED=true` is the repository variable enabling live Node execution. AI remains disabled with a zero budget. No new services, paid plans, caches or artifact uploads. Standard public GitHub runners are free: https://docs.github.com/en/actions/concepts/billing-and-usage . Keep this repository public; reassess cost before changing visibility.

**Emergency stop:** click emergency pause in dashboard Settings (authoritative D1 setting), then disable the Threads publisher workflow or set `THREADS_PUBLISHING_ENABLED=false`. Pause prevents a new irreversible publication intent; an API request already in flight cannot be recalled. Do not retry unknown publication outcomes: inspect the post/Meta account and reconcile through existing tools. Resume only after resolving the cause and confirming exact account identity.

Dashboard Analytics shows actual latest snapshots, category totals, best observed posts and weekly publication counts. Missing metrics remain unavailable; counts are not installs. Existing approximately24/72h collectors and token refresh run in Node. Sophisticated strategy updates and paid generation are not called. Dot remains a supported file exchange, not an API; follow DOT-OPERATIONS.md when reviewed supply falls below7days. When eligible content runs out, no filler is generated.

The older sections below describe historical execution and features; this section owns the active execution path.

---

> Growth 2.0 update (December 2): ADR-002 supersedes paid generation/R2/7-post assumptions below. Current operation uses zero-cost guards, static media, 3/day (max5), account-bound approvals and versioned exchange. See SETUP.md, FREE-OPERATIONS.md and GROWTH2-ACCEPTANCE.md. The retained text records v1 behavior/evidence where explicitly historical.

# Operations and recovery

## Routine review

Open Overview for actual queue/account/usage state. Review copy, media, links and schedule in Studio. Approve only the exact saved revision; stale-tab conflicts require refresh. The initial calendar has 7/day; volume changes affect future generation and publication caps, not silent rewriting of existing approved schedules. Reschedule/cancel surplus drafts explicitly. Default link target2/day, configurable0–3. Existing seed contains two links/day. New schedules use Eastern daytime with jitter and DST; old slots expire after two hours to prevent catch-up bursts.

Cron invokes the same `tick` as the authenticated scheduler button. D1 is the durable queue: `draft → approved → processing → publishing → published`. Edits return to draft. Retry timestamps and attempts survive restarts. One child container creation/status probe per tick supports slow carousels without long blocking loops. Terminal states include cancelled, missed, failed and ambiguous. No laptop or Codex session is needed after authorized cloud activation.

## Emergency stop

Switch **Pause automation** on in Settings (`PUT /api/settings {"pause":true}`). This atomically patches only pause; learning/config updates cannot silently undo it. It prevents further generation, publication and public media delivery, including a final check before irreversible publication. A request already transmitted to Meta cannot be recalled. For an incident, also disable the Worker cron/live deployment gate or revoke token in Meta. Disconnect via `DELETE /api/connection` atomically pauses and deletes stored token/state. It does not remove already-published remote posts. Do not retry unknown final publishes.

## Publication uncertainty

Publishing intent is durable before the final request. Transport timeout/crash or failure to persist confirmation creates an ambiguous job. Recovery catches expired **or null** publishing leases. It never blindly retries final publication. Use authenticated `POST /api/reconcile/:id`: only Meta `PUBLISHED` plus one exact recent own-account text/timestamp match resolves the record. Matching may remain unavailable if remote text transforms, media-only differences or pagination obscure it; operator verifies the account/permalink and preserves evidence. A container still FINISHED after a timeout is not proof that no publish occurred. Do not reset status/repost until that uncertainty is resolved. Unpublished orphan containers may expire naturally; they are not public posts.

Conservative autonomous capacity slots remain held for ambiguous/failed attempts. Do not manually clear them to force throughput unless the outcome has been independently resolved. Owner manual approval overrides policy approval provenance for that reviewed revision; it does not permit duplicate publication of a locked published/ambiguous record.

## Errors and notifications

Safe `events` store timestamp/kind/entity/code, never request bodies, tokens, comments or raw provider error strings. Overview surfaces recent events. Tick failures send a minimal code/identifier payload to the optional existing HTTPS `ALERT_WEBHOOK_URL`; no notification provider is created. Ambiguous publication is logged as an alert; inspect health routinely. Configure a provider-native alert for scheduled invocation failures and alert-event logs after owner approval. Cloudflare outage/DB failure cannot reliably notify from the failing service, so provider monitoring is a necessary production acceptance step. Token errors pause useful provider work until reconnect/refresh; no fallback credentials.

Meta transient pre-publication errors use persisted exponential jitter with bounded attempts. Permanent permission/validation errors fail for review. The 45-minute spacing restriction directly defers to the next eligible time without consuming failure retries. Publishing quota is fetched from Meta; do not hardcode a higher limit. Retry work is never implemented with sleeps or retry-until-green.

## Tokens and grants

Long-lived tokens are refreshed when within14 days of expiration and at least24h old. Expired tokens cannot refresh; reconnect in Settings. Token refresh uses ciphertext comparison to prevent overwriting a newer credential. Monitor app review/permissions and private-profile reauthorization conditions separately from token expiry. Rotate admin secret using provider secrets; tabs must reconnect. Encryption-key rotation requires decrypt/re-encrypt in an owner-controlled maintenance process or disconnect/reconnect; replacing the key alone makes existing ciphertext unusable. Never print tokens in migration/debug output.

## Analytics and learning

Snapshots are attempted in age windows24–48h and72–96h. Stored `age_hours` discloses actual observation age; they are approximately24/72h measurements, not historical point estimates. Outages can miss windows, leaving unavailable observations rather than fabricated backfills. Partial metrics remain null. Primary score requires known views/likes/replies/reposts/quotes; shares are collected when available but excluded consistently from the score. Formula: `min(0.30,(likes+2*replies+3*reposts+3*quotes+500*0.03)/(views+500))`. No acquisition inference.

Weekly reports use mature72h snapshots from the last28 days, requiring40 posts including8/category. Each post has equal score weight; smoothing and cap reduce small-sample/viral effects. Mix shifts approximately2 percentage points with exploration. Reports explain the decision and retain dimensions, winners/losers and proposed matched experiments. Weekday/time/link effects remain observational and can be confounded. When acquisition data becomes sufficient, assess qualified visits/downloads rather than optimizing engagement alone.

Replies are fetched from own posts in the last7 days, with bounded pagination (up to300 top-level replies/poll). High-volume overflow/deeper threads may require manual platform review. No stranger outreach, fake identities or autonomous replies. Review suggestions before copying a response to Threads; do not request personal photos or payment details publicly.

## Data retention, export and deletion

Scheduled cleanup runs before pause/provider checks: OAuth states expire after10min; events after30days; observed replies after90days. Credential deletion is immediate through disconnect. D1 provider backups/time-travel retention is controlled by Cloudflare account policy and is not instantaneous erasure. Aggregate post/snapshot/strategy/report/acquisition/usage history is retained until owner export/purge. Draft content includes marketing material only. R2 holds reviewed marketing assets only; no personal source library access.

Export the isolated D1 via `wrangler d1 export DB --remote --output <secure-backup-path>` only with authorized account access. Treat exports as sensitive (encrypted token ciphertext and comments); keep encryption key separate. Export before schema updates. To retire service: pause, disable live+AI/cron, revoke Meta grant, disconnect, export needed aggregates, then explicitly delete isolated marketing DB/bucket/Worker after owner confirmation. Never touch native app or Supabase resources. Local `.wrangler/` cleanup affects only this marketing dev state; preserve it if reviewing queued edits.

## Autonomous policy changes

Default no policy. When explicitly authorized, strict categories/link/media/maxDaily policy can approve only newly generated provenance-checked drafts after a separate critic pass. Missing/malformed/revoked policy leaves or returns work to human review (pending approved jobs fail closed with policy error). Both calls count against daily/monthly costs. Pause before changing deployment policy; review new consent/version/reference. Revocation does not erase existing Threads posts. Budget/model changes require verified rates for the exact deployment model. Model/critic errors are never permission to bypass checks.

Initial seed refinements use per-post topics and explicit hook types, varied Eastern minutes, and hypothetical scenarios without invented first-person experiences. The data model separates hook text from hook type, so category/style/hook comparisons group comparable posts rather than ninety-eight unique opening sentences.

## Current zero-cost REVIEW deployment

See [remote acceptance](CLOUD-REVIEW-ACCEPTANCE.md). Open the dashboard with `npm run dashboard:open` on the owner's Mac; the token is copied locally, never printed. `npm run metrics:remote` reads provider telemetry with existing restricted OAuth. No billing-write/paid logs/R2 is needed. The service is paused, MODE=REVIEW, LIVE_PUBLISHING=false, AI_ENABLED=false, ZERO_COST=true. Those deployment gates persist even if someone changes the pause setting. Emergency pause remains available in Settings; do not enable live posting during Meta connection. Remote DB/Worker resources are dedicated to marketing. The historical v1 paid-critic policy above stays blocked.
