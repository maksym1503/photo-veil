# Growth 2.0 focused QA — December 2, 2026

Local acceptance passed. The isolated review workspace remains paused with no
confirmed account, no live publication, and 108 unapproved drafts: 98 seeded posts
plus ten labeled example imports. Those additional imports exist only in the
isolated `.wrangler/growth2-bench` state used for QA.

## Roles and evidence scope

Root coordinated architecture, implementation, independent review, package checks,
and benchmarks. The frontend/exchange implementation thread was reused for focused
QA under the engineering workflow; this is not claimed to be an independent
reviewer. No nested agents were used. This report adds no product changes.

Actual integration target was the root-owned local Worker at
`http://localhost:8792` backed by isolated local D1. No fake OAuth identity or
provider performance fixture was inserted. The ignored local admin token was read
into memory only; retained evidence was scanned and contained no local credential.

## Validation

| Check | Result | Evidence |
| --- | --- | --- |
| Final package checks | Root reports 87/87 tests passed, including all original 58, and typecheck passed | Root-owned final `npm run check` |
| Dependency audit | Root reports zero vulnerabilities | Root-owned final audit |
| Build preparation | Root reports deployment build dry run passed; six registered media assets verified | Root-owned build/media checks |
| Actual Worker HTTP | 23 targeted checks passed | [HTTP results](../content/exchange/validation/real-worker-http.json) |
| Actual browser | Eight screens at desktop 1440 × 1080 and mobile 390 × 844; 16 combinations passed | [Browser results](../content/exchange/validation/real-worker-browser.json) |
| Visual inspection | Real local Exchange desktop/mobile screenshots inspected | [Desktop](../content/exchange/validation/worker-exchange-desktop.png), [mobile](../content/exchange/validation/worker-exchange-mobile.png) |
| Frontend contract coverage | Separate temporary fixture checked account-confirm/switch/launch payloads and file input | [Explicitly labeled fixture results](../content/exchange/ui-contract-validation.json) |

See the [local evidence notes](../content/exchange/validation/README.md) for precise
conditions. Fixture checks and actual Worker checks are kept distinct.

## Actual behaviors verified

- State returned 30 posts; three sequential page requests loaded the remaining
  history with the same account generation. The original 98 and subsequent 108
  posts loaded without duplicate IDs. A stale page generation returned 409.
  The client caps automatic loading at four total pages/120 posts.
- Raw state/page responses supplied no revision hashes. Browser-derived SHA-256
  over the exact five-field text/media/schedule/link/account representation matched
  an independent Python calculation. A real edit using that hash returned 200;
  deliberately stale revision returned 409. A supplied compatibility revision was
  preserved by the client helper.
- Fresh-revision approval was rejected at the real unconfirmed-account guard.
  No identity was fabricated to obtain a successful approval. Posts retained draft
  status and null approval hashes, and the original copy/media/logical schedule
  used for the edit exercise were preserved.
- Missing authentication and encoded asset bypass variants were denied. Registered
  Club Run media loaded through authenticated fetch/blob at its expected 660-pixel
  width. Browser checks found zero runtime exceptions, zero CSP violations, and no
  horizontal page overflow across the tested screens/sizes.
- The ten-post transition JSON package imported as fresh unreviewed drafts. Exact
  replay returned the same internal IDs without duplication; changed content under
  an accepted package ID returned 409. Actual JSON/Markdown exports contained the
  108 local drafts, without manufactured account metrics or audience identities.
- Zero-cost paid generation returned 403. Launch preview supplied a proposed plan;
  applying it without confirmed identity returned 409. No launch, account switch,
  live activation, or provider authorization was performed.
- Paid model/budget/automatic-generation controls were absent. Free-tier evidence
  and limits were displayed. Credentials were absent from localStorage and
  sessionStorage; disconnect cleared token, state, and blob cache.

The broader automated suite covers strict exchange schema/byte/count boundaries,
feature and registered-media validation, original/source preservation, idempotency,
atomic rollback, account generation fencing, scoped exports, zero-cost enforcement,
and the retained original publication/security behavior. Its deterministic provider
mocks do not establish remote provider acceptance.

## Performance interpretation

Root's local benchmark work uses approximate local V8 measurements, not Cloudflare
remote CPU billing measurements. Earlier measurements preceded later D1 delta
instrumentation and are not presented as final free-plan guarantees. This report
makes no claim that every deployed request meets a provider CPU allowance. Remote
free-plan limits, account-wide usage and production behavior remain unverified
until authenticated provider acceptance. No paid upgrade or charge-capable action
was used to bridge that gap.

## Findings and remaining gates

No unresolved local product failure was found in the tested scope. CTO acceptance
covers merge preparation; it does not authorize external activation. Provider
remote authentication remains blocked. The owner's Dot GitHub permissions,
recurring tasks, actual OAuth connection, real Meta media/publication lifecycle,
remote analytics/acquisition and Cloudflare free-plan CPU accounting were not
verified. No Dot invocation API is assumed and no saved task is claimed created.

Protected checks and root integration remain required for merge. Live account
consent, publication activation, paid services and irreversible actions retain their
separate owner gates. No product/source edits were made after this report as part
of the focused QA assignment.
