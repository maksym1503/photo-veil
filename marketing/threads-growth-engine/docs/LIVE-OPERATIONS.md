# Controlled LIVE operation

The owner authorizes only the individually reviewed account-bound queue: at most three posts/day, one App Store link/day, and the exact introductory text. Main configuration defaults to paused REVIEW; the authenticated dashboard and public /health show actual deployed mode. No paid AI, billing, R2, arbitrary import approval or unsolicited replies are enabled.

## Deployment gates

The controlled-deploy script is dry by default. Its --execute flag stages paused REVIEW on existing dedicated resources without seeding or replacing content. It verifies plan evidence, resource identity, supported secrets and pause. Authenticated POST /api/system/arm-live records the first LIVE epoch once with the exact owner authorization reference; staging evidence is preserved and concurrent health changes reject arming.

The --execute --live deployment requires the exact individually approved introduction, reviewed identity and 3/day, 1-link settings, then remains paused. Its initial canary gate permits only the intro's actual internal UUID, resolved through its idempotent import receipt. After a failed CPU acceptance, `--recovery-canary` selects a separately reviewed text-only inventory item, matching the versioned editorial manifest and an exact new approval. The original published intro and first LIVE epoch must remain intact. Recovery evidence must cover preparation as well as dispatch; an idle healthy window cannot retroactively pass the failed introduction. The --accept-canary flag requires a real published ID/permalink and healthy delayed provider samples covering dispatch and extending beyond publication. This remains sampled evidence, not proof of every request's CPU. No queue is released merely because content appeared in a file.

## Routine operation

Five-minute cloud Cron works without a Mac or Codex session. Separate phases bound monitoring, maintenance and analytics. Durable creation, FINISHED readiness and publication checkpoints imply approximately 10–30 minute scheduling latency. Atomic final intent enforces actual Eastern-day capacity and 45-minute spacing. Jobs older than two hours expire rather than burst.

Official combined insights requests reduce CPU. Unsupported combinations fall back incrementally with individual observation times; unavailable values stay null. Engagement is never converted into installs. After seven real days review reliability, quality, reach, links, provider CPU/D1 and account health. Five posts/day still needs separate explicit authorization; the current server cap stays three.

## Emergency stop and replenishment

Choose Pause publishing in dashboard Settings, or authenticated PUT /api/settings with pause=true. The durable stop also blocks public media delivery. A transmitted request cannot be recalled. Revoke VeilGo in Threads or disconnect during an account incident; never retry an ambiguous final publication. Credential/identity/publishing-permission failures, ambiguity, stale/failed monitoring and severe resource incidents automatically pause and never automatically resume.

Below seven reviewed days, the dashboard persists a deduplicated alert and replenishment notice. An optional pre-existing free HTTPS receiver may mirror alerts; none is silently purchased. Empty eligible supply idles publication while analytics continue, without filler.

The Dot operating kit retains daily research, weekly editorial/performance proposals and monthly acquisition review through supported JSON/Markdown or authorized GitHub exchange. No Dot API or automatically configured recurring Dot task is assumed. Imports remain unapproved. Keep tokens out of content packages and public GitHub files.

Actual runtime identity, quota, exact approval hashes, publication receipt and provider intervals are retained in ignored operational records. Public post links and current status belong in the final handoff; mocks and unauthenticated probes are never real publication evidence.

## Current evidence and identity drift

Read [actual LIVE acceptance](LIVE-ACCEPTANCE.md) before operating. The introduction exists publicly; it must never be republished. REVIEW benchmarks do not prove the optimized final publication fits Free CPU. Any failed canary keeps the rest paused.

On December 4 the official `/me` endpoint began reporting `@privacy.app24` for the same immutable account ID originally reviewed as `@viral.football24`. Token/grants remain valid. A fresh authenticated POST `/api/accounts/verify` now verifies the same reviewed immutable ID/generation and updates only display metadata with an audit record. This alias-only case does not require new account approval; changed immutable identity fails closed. Do not reconnect OAuth or repeat tester invitations merely to update a handle. Preserve history under the immutable account ID. The actual permalink returned by Meta is `https://www.threads.com/@privacy.app24/post/DghLxIPEdAi`.
