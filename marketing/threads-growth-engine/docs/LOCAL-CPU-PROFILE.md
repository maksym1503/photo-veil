# Local native workerd CPU diagnostic

## Updated request profiles — December 5, 2026

Reran the unchanged local profiler on the updated runtime at 07:41:00–07:41:17 UTC. Dashboard formatting and all five focused dashboard tests also passed, including the real state endpoint's status totals beyond 120 posts and account isolation. No runtime, fixture, test or profiler source was edited during this rerun.

New artifacts: `.wrangler/profile-state-6638b0ee/summary.json` plus `active-history-ready.cpuprofile`, `active-history-publish.cpuprofile`, `cancelled-history-ready.cpuprofile` and `cancelled-history-publish.cpuprofile` in that directory. Recorded source SHA-256: `4c5b35196d051d2f13203ff299ba6a239178f06de3cbace35d5e2df099e1f831`.

| First request after local readiness | HTTP proof | Sampled JS ms | GC ms (samples) | Program/unattributed ms | Native/unattributed ms | Idle ms | Wall ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 98 active history rows, readiness | 203 | 20.665 | 0.112 (1) | 9.492 | 3.450 | 6.720 | 43.979 |
| 98 active history rows, final | 200 | 16.396 | 0.711 (5) | 14.450 | 1.764 | 18.231 | 52.250 |
| 98 cancelled history rows, readiness | 203 | 18.237 | 0 (0) | 0.388 | 0.642 | 19.277 | 40.623 |
| 98 cancelled history rows, final | 200 | 22.809 | 0 (0) | 5.268 | 1.048 | 17.713 | 47.683 |

Active readiness's largest named self frame is Cloudflare's D1 `_send`: 12.573 ms self / 12.961 ms inclusive. Active final's largest named JavaScript self frame is D1 `aggregateD1Meta`: 3.909 ms. Content `quality` is 3.175 ms inclusive, including `signature` at 1.497 ms self / 2.027 ms inclusive. Cancelled comparisons instead show large facade samples (`__name` 8.073 ms self at readiness, facade `fetch` 10.575 ms self at final), demonstrating how strongly a single local capture varies. Unattributed/program samples remain substantial. GC samples are included in every reported non-idle total.

The earlier ~17 ms formatter-initialization and ~6 ms successful-audit logging hot frames do not appear in these request captures. **Eager module initialization runs before the inspector profiler starts.** These are first HTTP request profiles after Wrangler announces readiness, not complete cold-isolate startup profiles; they cannot establish that formatter initialization disappeared from provider CPU accounting. The failed real Cloudflare CPU measurements remain authoritative. There is no acceptance or billing claim here, and subtracting these single-sample comparisons is not a reliable estimate of history cost.

All four phase proofs passed, native bridges remain three/four with zero fixture-only extra bridges, and only the owned local child process groups were stopped. Ports 8894 and 9294 were verified free afterward. No remote commands, real credentials or Meta requests were used.

## Initial request profiles — December 4, 2026

Ran `node --import tsx scripts/profile-live-cpu.mjs --compare-cancelled` on December 4, 2026 UTC. This diagnostic profiles the unchanged rehearsal fixture and production tick with local workerd/D1, synthetic credentials and strict synthetic Meta transport. Each phase starts a fresh local Worker and records its first `/probe` request with V8's native inspector profiler at a requested 100 μs interval. Native clocks remain unchanged.

Results and raw profiles are retained under `.wrangler/profile-state-28b4f54b/`. The directory contains `summary.json`, four `.cpuprofile` files, synthetic seeds, isolated configuration and Worker logs. This ignored directory contains only synthetic data. The source digest is recorded in its summary.

| Single cold request | HTTP proof | Sampled JS ms | GC ms | Program/unattributed ms | Native/unattributed ms | Idle ms | Wall ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 98 active history rows, readiness | 203 | 25.231 | 0 | 13.287 | 13.554 | 11.455 | 57.553 |
| 98 active history rows, final | 200 | 49.540 | 0.579 | 13.958 | 1.498 | 15.744 | 79.277 |
| 98 cancelled history rows, readiness | 203 | 32.741 | 0 | 13.652 | 1.421 | 5.629 | 52.426 |
| 98 cancelled history rows, final | 200 | 44.430 | 0 | 15.630 | 0.936 | 19.619 | 73.837 |

All cases retain 99 posts. The comparison changes only the 98 history-row statuses, leaving them present and keeping the synthetic current post, credentials, settings, fresh provider state and quota equivalent. Readiness uses a null readiness checkpoint; final publication uses a fresh checkpoint. Readiness uses three native bridges, final uses four; the fixture contributes zero extra bridges and respectively nine/twelve explicit guard/proof SQL statements.

The dominant identifiable final-phase frame is the anonymous formatter initializer under `localDay → publishIntent`: 17.850 ms self in the active-history sample and 16.985 ms in the cancelled-history sample. `src/schedule.ts` lazily constructs the `Intl.DateTimeFormat` used by `localDay`; the cold initializer is the leading investigation target in these profiles. The active final sample's content `signature` frame contributes 1.522 ms self / 2.002 ms inclusive. These samples do not establish history comparison as the dominant cost.

`queueMetaAudit` contributes 5.762–8.359 ms self across the four profiles; this function includes a console log. Local logging/inspector overhead may be attributed there. The active readiness profile also has 16.873 ms inclusive in D1 array conversion, including a 12.111 ms unattributed `text` frame. Program/unattributed samples are substantial in every case and remain explicitly reported.

GC is included: the active final sample contains four GC samples totaling 0.579 ms. That is a sample count, not a count of individual collections. The other three profiles contain no sampled GC; that does not prove no collection occurred.

This is one cold sample per case. Sampling, startup, console/inspector overhead, scheduler effects and native work make direct subtraction unreliable. Wall time includes HTTP and local D1 I/O. V8 native/unattributed frames cannot be converted into exact provider CPU billing, and some native/D1 work can be missing. These results establish investigation targets and **do not certify Cloudflare Free CPU or publication acceptance**.

The initial local start exposed workerd's rejection of named data exports in an entry module. The script now generates a default-only entry shim importing the unchanged fixture. No runtime, fixture, test or application source was modified. Only the script's detached child process groups were stopped; ports 8894 and 9294 were verified free afterward. Every D1 CLI command explicitly uses `--local`; all HTTP/inspector access is loopback, and no remote resources or real credentials are used.
