# Actual controlled LIVE evidence

This record contains public post metadata and sanitized provider measurements, never credentials. Mock tests do not establish public publication or Free compatibility.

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
