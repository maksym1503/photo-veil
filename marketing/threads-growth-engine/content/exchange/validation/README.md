# Growth 2.0 local Worker verification

Actual target: `http://localhost:8792`, root-owned isolated
`.wrangler/growth2-bench` D1 state. No provider identity, credentials or metric
fixture was inserted into this real run. Admin authentication was read from the
ignored local `.dev.vars` into memory and never retained in results/screenshots.

- [HTTP results](real-worker-http.json): 23 checks passed. State/page requests
  loaded the original 98 posts in four bounded requests; stale generation returned
  409. Missing authentication and encoded asset bypass variants were denied.
  Zero-cost generation returned 403. Launch preview showed a proposed plan, while
  applying it without confirmed identity returned 409.
- The ten-post transition example imported as fresh unreviewed drafts. Identical
  replay returned the same IDs; a changed accepted package ID returned 409.
  Actual JSON/Markdown exports contained the 108 real local drafts. No metrics,
  AI usage, approval, account identity or live activation was invented. The ten
  labeled sample drafts remain in this isolated state for review.
- [Browser results](real-worker-browser.json): all eight screens at 1440 × 1080
  and 390 × 844; 16 combinations without page overflow, runtime exceptions or CSP
  violations. The real UI loaded 108 unique posts in state plus three sequential
  page requests, each pinned to the same account generation.
- Raw state/page responses had no revision hashes. The browser derived missing
  five-field SHA-256 revisions; an independent Python calculation matched. A real
  edit with the derived revision returned 200. A stale revision returned 409;
  fresh-revision approval was blocked by the actual unconfirmed-account guard.
  No fake production identity was used to bypass it.
- Registered Club Run PNG preview loaded via authenticated fetch/blob at 660px.
  LocalStorage/sessionStorage stayed empty; disconnect cleared memory and blobs.
  All posts remained drafts with null approvals and publishing stayed paused.
- [Desktop Exchange](worker-exchange-desktop.png) and
  [mobile Exchange](worker-exchange-mobile.png) were visually inspected.

The preceding `../ui-contract-validation.json` is explicitly a temporary frontend
fixture check of account-confirm/switch/launch request shapes and file input.
It is separate from the actual Worker run, which did not fabricate an OAuth
candidate or confirm/switch any real account.

This verifies local behavior, not remote Cloudflare free-plan CPU accounting,
OAuth/provider integration, Dot permissions/saved schedules, or publication.
No external service was activated and no paid AI/image calls were made.
