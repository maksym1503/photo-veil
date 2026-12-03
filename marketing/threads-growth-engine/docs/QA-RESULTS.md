# Local review-mode QA — December 1, 2026

Result: local Worker/D1 and browser acceptance passed. The system remains in REVIEW
mode with automation paused, all 98 posts in draft, and no provider credentials,
remote publications, account snapshots, reports, or paid AI usage recorded.
This is not evidence of external provider integration or authorization to activate it.

## Roles and scope

Root coordinated backend implementation, independent review, and automated checks.
The frontend implementation thread was reused for focused QA as permitted by the
engineering workflow; this QA thread is not claimed to be an independent reviewer.
No child agents were spawned here. Read the QA role and existing CI testing strategy
and matrix; verification targeted this separate marketing Worker, not the iOS app.
No native app tests were needed or run for these marketing-only changes.

The only final product edits assigned before QA were browser `expected_revision`
mutation fields and effective automatic-approval policy wording. Subsequent QA made
no product changes. No credentials were printed, committed, or stored in evidence.
The ignored local admin token was read into process/browser memory only.

## Validation evidence

| Layer | Result | Evidence |
| --- | --- | --- |
| Frontend syntax | `node --check public/app.js` passed | Local command |
| Automated package checks | Root reported final `npm run check` passing 58 tests and type checking after the ws 8.23.1 override; full `npm audit` found zero vulnerabilities | Root-owned terminal run |
| Real Worker HTTP | 25 targeted checks passed against localhost:8787 and seeded local D1 | [Sanitized HTTP results](../content/evidence/worker-http-qa.json) |
| Real browser | Seven screens at 1440 × 1080 and 390 × 844; 14 screen/width combinations, no page overflow, zero runtime exceptions, zero CSP violations | [Browser results](../content/evidence/worker-browser-qa.json) |
| Actual scheduled callback | Wrangler's documented `/cdn-cgi/local/scheduled` returned 200 `ok`; final state remained paused and unchanged | [Scheduled-handler results](../content/evidence/worker-scheduled-route-qa.json) |
| Original content and assets | 98 original draft posts, 28 links, six approved registered images; idempotent SQL import and image inspection previously passed | [Editorial/frontend evidence](../content/evidence/README.md), [media provenance](../content/media-provenance.json) |

Retained real-Worker screenshots: [desktop overview](../content/evidence/worker-overview-desktop.png),
[mobile overview](../content/evidence/worker-overview-mobile.png),
[desktop studio](../content/evidence/worker-studio-desktop.png).
These show synthetic marketing content and genuine empty account metric states;
no provider analytics or fabricated growth metrics were injected into this run.
Screenshots and real-Worker checks preceded root’s final editorial refinement: story
prose now explicitly describes hypothetical scenarios, times vary roughly 10am–9pm
ET, and migration 0003 adds per-post topics and explicit hook types. Root reports no
UI behavior changes in that refinement; the screenshots retain the earlier copy
and schedule rather than claiming to capture the final refreshed D1 seed.

## Behaviors verified against the actual Worker

- Authenticated state contained 98 posts, six media registry records, current
  revision hashes, and the expected paused REVIEW configuration.
- Unauthenticated API/media access and encoded-media bypass variants returned
  401/403/404. Public-prefix asset probes and `.dev.vars` were not exposed.
- Authenticated approved PNG bytes loaded successfully through the real UI's
  authenticated fetch and blob preview. The real image resolved at its expected
  660-pixel width. CSP allowed intended styles and blob images without violations.
- Missing `expected_revision` returned 409. An exact saved draft approved with a
  matching stored revision hash. Editing cleared approval; approving a stale
  revision returned 409. Browser edit and approve requests included revisions and
  returned 200. Original text, media, logical schedule, and draft state were restored.
- Settings persisted pause. The real tick endpoint returned `paused:true`.
  The actual scheduled callback was then dispatched successfully; all 98 posts
  remained drafts with null approvals and zero remote IDs/AI usage/metrics/reports.
- The report API returned null rather than invented analysis. OAuth with absent
  configuration returned 503. Generating for an already-full target day safely
  returned `inserted:0`, leaving the dataset unchanged.
- Browser credentials were absent from localStorage/sessionStorage. Disconnect
  cleared token, state, and blob cache. Settings displayed effective policy status
  without an unconditional claim that automatic approval is always disabled.

Earlier isolated frontend contract checks also covered separate 24h/72h historical
series, latest-snapshot deduplication, nine grouped report dimensions, ranking scores,
nonoverlapping single-period/source acquisition totals, link-target settings, media
selection/edit payloads, unsaved approval blocking, alternative copy, ET/UTC labels,
and UTF-8 byte validation. Those used a temporary browser fixture and are explicitly
separate from the real Worker run, which had no performance observations to plot.

## Initial QA assertion corrections

Two initial assertions described the expected result too narrowly. They were
diagnosed before targeted continuation; neither was treated as a product failure.

1. Restoring a seeded `...Z` schedule through the edit API produces the canonical
   equivalent `...000Z`. The revision therefore changes despite the same logical
   publish time. The corrected restoration check compares text, media, parsed time,
   draft status, and null approval rather than demanding the original string hash.
2. The generation endpoint returned 200 with `inserted:0` because tomorrow already
   had seven seeded posts; it did not attempt an AI call. The initial expectation
   of an AI-disabled error was invalid for a full day. This run establishes a safe
   no-op, not provider-disabled request coverage. The initial diagnostic is retained
   in [HTTP assertion evidence](../content/evidence/worker-http-qa-failure.json).

The legacy `/__scheduled` test path returned 404. Root supplied this installed
Wrangler's documented `/cdn-cgi/local/scheduled` path; that actual callback passed.
No timeouts were increased, no arbitrary app sleeps were used, and no failure was
retried without first identifying the test expectation/path mismatch.

## Limits and owner actions

No unresolved local product failure was found in the tested scope. The inactive
policy branch and actual remote OAuth, AI generation, encrypted provider token
lifecycle, Meta image/container publication, analytics collection, external alerts,
and authorized App Store acquisition import require their respective deterministic
or separately approved integration validation. This local run did not activate an
autonomous policy, contact Meta/AI services, spend credits, deploy, publish, or release.

Production setup, owner approval references, provider registration/credentials,
budget and exact-content/publication acceptance remain root/owner gates. No owner
action is needed to preserve the completed paused local review workspace.

Final root integration check after editorial refinement: 58 tests/typecheck pass, full npm audit reports zero vulnerabilities, fresh seed imported twice gives 98 draft/null approvals + six media + 98 rule passes. Final actual Worker state and actual scheduled callback were rechecked after restart; see `content/evidence/final-local-state.json`. A temporary local refresh helper initially split multiline SQL values incorrectly; it was corrected to emit quoted SQL directly from structured drafts and the actual local D1 refresh then passed. Production seed import itself passed and remains idempotent.
