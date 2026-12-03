# Frontend and editorial validation

Validated locally on December 1, 2026. No provider registration, paid services,
remote database writes, external publishing, or personal photos were involved.

- `node --check public/app.js`: passed.
- `python3 content/build-calendar.py`: 98 unique original drafts, 14 days,
  seven slots/day in America/New_York, 28 App Store links, exact category mix
  29/25/20/10/14, maximum 320 UTF-8 bytes. No repeated four-word openings.
- `node --experimental-strip-types scripts/seed.ts`: printed SQL without network
  access. Applied twice to an in-memory SQLite database using the actual migration:
  98 posts and six media remained; all posts draft with null approved hash.
  Registered media SHA-256 values matched attached assets.
- Installed Chrome headless via DevTools: all seven screens at 1440 × 1080 and
  390 × 844; no horizontal page overflow or JavaScript exceptions. Local harness
  returned the real seed calendar and empty metrics; no production fixture exists.
- Browser actions verified editor preview updates, edit API payload, bearer header
  on every API request, authenticated image fetch rendered as a blob URL, empty
  localStorage/sessionStorage, and cleared token/state/blob cache on disconnect.
- Four original educational cards rendered from retained SVG sources using the
  installed Chrome; two Club Run panels proportionally resized from canonical
  approved artwork. Reviewed all six in `media-review.png` with image inspection.
  No invented application interface. `media-provenance.json` records sources/hashes.
- Inspected `dashboard-desktop.png` and `dashboard-mobile.png`: retained screenshots
  show only original editorial drafts and empty account metrics from the local harness.

The temporary browser harness was not added to the application or its API. These
checks verify frontend integration shape and seeded data, not provider authorization,
real posting, provider analytics correctness, or the backend scheduler. Root owns
backend tests and independent review. Exact-content approval remains required.

Follow-up frontend checks (temporary local browser fixture, no real provider data):

- Historical SVG shows separate per-post 24h and 72h view series. Duplicate
  post/window observations select the latest capture; no snapshot totals are summed.
- Latest report exposes winners/losers with model scores and nine expandable grouped
  dimensions: topic, category, style, hook, media, link, hour (ET), weekday, length.
- Verified download summary selects one exact date range and source, deduplicates
  campaign rows, excludes suppressed/unavailable values, and keeps overlapping
  periods or alternate sources out of that total. The selected period/source is visible.
- Link target 0–3 was included in the settings PUT. Registered approved artwork
  selection sent the exact media array on edit, showed selected previews, and blocked
  approval with unsaved media changes. Selection is capped at 20 images.
- Saved alternative copy could be chosen without saving or approving; unsaved approval
  remained blocked. A 126-emoji string correctly displayed 504/500 UTF-8 bytes and
  failed form validation. Editor showed both ET and UTC schedule labels.
- Updated Analytics with actual-shape fixture report/snapshots had no horizontal page
  overflow at 1440px or 390px. SVG/mobile layout inspected locally. Fixture metric
  screenshots were not saved as genuine analytics evidence.

These are frontend contract/behavior checks. Root separately validates the actual
local Worker, schema, API authorization, publishing and provider integration.

Final root refinement: story copy now uses explicit hypothetical scenarios, per-post topics/hook types, Codex seed provenance, and varied minutes around 10 a.m.–9 p.m. ET. Earlier screenshots retain the preceding calendar timestamps. All 98 revised drafts pass runtime filters; final local state is recorded in `final-local-state.json`. The final seed command is `npm run seed --silent` (tsx), which now also persists runtime rule-check results.
