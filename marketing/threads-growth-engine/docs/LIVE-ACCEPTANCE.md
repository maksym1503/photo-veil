# Actual controlled LIVE evidence

This record contains public post metadata and sanitized provider measurements, never credentials. Mock tests do not establish public publication or Free compatibility.

## Current status — December 5, 2026

The existing dashboard is deployed at https://vail-threads-growth-review.veil-38f.workers.dev, version `9b20a4d5-f4e2-44e7-bf41-688e75438b56` from source `45d3038`. It is **paused REVIEW**, LIVE publishing false, paid AI false. Actual remote QA verified public health, unauthorized state rejection and authenticated totals. The original 58 tests remain within 234 passing implementation tests; the isolated DO feasibility fixture adds five passing tests.

Official `/me` at 08:04:18 UTC returned **@privacy.app24**, immutable ID `29299915606355199`, reviewed generation 0. An audited compare-and-swap synchronized only the stored display alias. The same-ID alias change does not switch accounts, approve a new account, modify the public profile or require a repeat tester invitation. CTO review confirmed that existing account-ID authorization still applies; the earlier alias-confirmation question is no longer a blocking gate.

At 08:05:02 UTC the official token debugger returned `is_valid=true`, that same user ID and current grants `threads_basic`, `threads_content_publish`, `threads_manage_insights`, `threads_read_replies`. Actual publishing quota was **0/250 per rolling 86,400 seconds**. This rolling usage reset does not mean the original post was deleted or unpublished.

The 84 individually reviewed inventory drafts were rescheduled and individually reapproved through exact-revision dashboard APIs. The 28-day calendar begins December 5 at **10:04 AM Eastern** and ends January 1 at **8:56 PM Eastern**, three posts per Eastern day, maximum one campaign link per day. Full manifest hashes and before/after approval hashes are retained privately. The 14 rejected drafts remain cancelled; the original intro remains the single published row. Reschedule again if CPU acceptance misses a scheduled slot; do not unpause an overdue batch.

The actual 24-hour observation collected through the official API at 07:39:09 UTC is **11 views, 3 likes, 0 replies/reposts/quotes/shares**. It was collected manually during paused recovery, not by an operational LIVE scheduler. One post is statistically weak evidence; no installs, product-page views, trials or subscriptions are inferred. Updated sanitized JSON/Markdown performance exports are ready for file exchange with Dot; no direct Dot connection or scheduled task has been demonstrated.

Provider observation at 08:05:39 UTC showed 13 paused Worker samples, maximum reported p99 **8.322 ms**, zero errors; account-wide observed totals were 138 Worker requests, 27,693 D1 reads, 4,020 writes and 524,288 bytes storage. Those counters precede the subsequent 84-item rescheduling operation and are not current all-day totals. Paused samples do not certify publication. The isolated cold rehearsal of the latest runtime still failed at **14.566 ms text final**, **12.812 ms image final** and **10.685 ms image creation**. All eight observations and verified temporary resource deletions are retained in `SYNTHETIC-CPU-REHEARSAL-7.json`. Production CPU acceptance and unattended launch remain unresolved. ADR-005 permits a synthetic-only free runner feasibility test, not production adoption.

## First publication — verified; CPU acceptance failed

- Account: `@viral.football24`, app-scoped ID `29299915606355199`.
- Meta post: `18137633839780997`; [public permalink](https://www.threads.com/@viral.football24/post/DghLxIPEdAi).
- Meta timestamp: December 4, 2026, 07:38:54 UTC. D1 acknowledged publication at 07:39:01.980 UTC.
- Owner-authorized introductory text was published unchanged, text only, no campaign link.
- Confirmed through actual authenticated `/me`, direct post lookup and the account's own recent posts. D1 is `published`, contains the same remote ID/permalink and retains one actual Eastern-day reservation.
- First immutable LIVE epoch: `2026-12-04T07:36:21.794Z`.
- Sampled phase CPU: creation group p99 **17.150 ms**; readiness **19.006 ms**; final publication group **15.343 ms**; idle cron **13.785 ms**. Provider reported zero invocation errors. These observations **fail** the 10 ms requirement.
- Remaining queue was paused. The introduction must never be republished as a test or retroactively accepted using later idle telemetry.
- After publication the actual quota endpoint reported **1 / 250 posts per rolling 86,400 seconds**. `/me` again confirmed the exact account.

## Recovery acceptance

Pending. See ADR-003 for the bounded optimization and separate reviewed recovery-canary requirements. Remaining approved content is not unattended-operational until actual provider acceptance succeeds.

## Paused optimized runtime and provider recheck

Worker version `a69c2fd8-9579-41bb-b1f4-a3879c71a4e1` is deployed REVIEW with pause=true and paid AI disabled. Reported startup fell from 6 ms to 2 ms. Initial sampled requests on this version report 4.461–9.214 ms p99, including paused cron 7.116 ms, with zero invocation errors. These small, paused samples do **not** establish final-publication CPU acceptance. The preceding optimized version had a 14.638 ms fetch group, which remains a failed observation.

At `2026-12-04T16:26:02.430Z`, actual `/me` returned `privacy.app24` with the unchanged ID `29299915606355199`. `debug_token` returned is_valid=true and grants threads_basic, threads_content_publish, threads_manage_insights and threads_read_replies. Quota remained 1/250 per 86,400 seconds. Direct lookup verified the same introduction with the current permalink https://www.threads.com/@privacy.app24/post/DghLxIPEdAi. Owner confirmation of the changed handle was requested at that time. The later same-ID verification and CTO ruling above resolve the alias question; production CPU acceptance remains pending.

At `2026-12-04T16:37:34.173Z`, the same optimized version's expanded sample reached **10.004 ms**, on the forced inventory-health request at 16:29:57 UTC, with zero errors. This is a failure, even though it exceeded 10 ms by only four microseconds. The monitor retained pause. Account-wide observed usage was 469 requests, 42,576 D1 rows read, 2,457 written and 524,288 bytes of observed storage. Inventory query consolidation was subsequently implemented and independently reviewed; its remote acceptance is separate.

At 13:57:59 UTC, a fresh official provider query verified six actual paused Cron samples over the preceding window, maximum reported p99 **5.852 ms**, zero errors. Account-wide observed totals were 453 Worker requests, 87,032 D1 reads, 8,185 writes and 565,248 bytes storage. This confirms that the cloud Cron continues without a laptop session; REVIEW remains paused and this is not publication CPU evidence. PR #13 merged as `5191097145edcdec6b4b0caf15b150154d248142` after all three required checks passed (Apple gate 17m15s).
