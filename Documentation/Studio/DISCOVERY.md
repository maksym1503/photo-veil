# Product inventory and discovery research

`studio/discovery.py` exposes `inventory(project: Path)` for a dashboard and
`brief(inventory_dict)` for a product manager model context. It checks a short,
fixed list of repository files and markers. The result contains capability labels,
evidence paths and coverage booleans; it never includes source excerpts, photos,
OCR, credentials, private Studio memory or raw usage data. The research snapshot is
loaded from `research.json` beside the installed module, so an installed immutable
snapshot does not depend on the caller's checkout. The brief is bounded to 5,500
characters; the full inventory retains all dated source links and notes for the
private dashboard.

## Product and market snapshot

The current documented product combines on-device photo analysis, manual and
automatic visible-detail redaction, a per-copy choice to keep or remove supported
source metadata, a session-only visible text watermark, review before export,
processed-copy local gallery, and native Pro export access. Capability evidence
points to actual source, architecture and product documentation, plus the dated
Club Run App Store screenshot set. Evidence coverage means those artifacts exist
and their fixed markers are present; it is not a quality, release, or usage score.

The US App Store listing for product ID `6822230720` is available at
[Blur, Watermark & Metadata](https://apps.apple.com/us/app/blur-watermark-metadata/id6822230720).
The current public legal/support home is [veil-legal.pages.dev](https://veil-legal.pages.dev/).
On 2026-12-29, its home page returned HTTP 200, had an English document language,
canonical URL, title and H1, and linked Privacy, Terms and Support. The sampled
home page did not link directly to the App Store. `robots.txt` returned HTTP 200
with `User-agent: * / Allow: /`; `sitemap.xml` returned 404. These checks do not
show crawler visits, indexing, ranking, or traffic.

The opportunity set in `studio/research.json` is a set of hypotheses for a real
PM agent, not a feature roadmap or evidence of demand. It includes product
positioning and metadata comprehension alongside website improvements. Sampled
competitor observations come from US App Store listing text only. Listing claims
were not independently tested; these observations do not imply relative quality
or customer preference. No public product-level feature rejection was found in
the inspected README/ADR sources, and absence is not evidence that no rejection
ever occurred.

## Search and AI systems

Keep public pages useful, linked, clear and current. Google says links help it
discover pages and sitemaps can help discovery, but neither a sitemap nor passing
technical requirements guarantees indexing or ranking. Google's `Google-Extended`
is a robots product token for training and non-Search grounding controls; it does
not control normal Google Search inclusion. Google Search AI feature controls are
separate. OpenAI distinguishes `OAI-SearchBot` from `GPTBot` and user-triggered
fetching; Anthropic documents separate Claude search, user-fetch, and training
crawlers; Perplexity similarly distinguishes search and user-triggered fetching.
Check the current official source links in `research.json` before making a crawler
policy recommendation. A permissive robots file does not establish that any
system actually crawled or surfaced Veil.

## Routine checks and boundaries

Run the local inventory against the repository; `inventory()` itself does not
make network requests. A separate configured weekly checker may refresh the
anonymous GET checks only for the fixed home page, `robots.txt`, `sitemap.xml`,
and the Apple US lookup endpoint. Retain date, HTTP status, content type and
small structural facts only; discard response bodies. Do not fetch arbitrary
URLs, impersonate crawlers, bypass controls, modify robots/deployments, change
App Store metadata, or activate a new service. Failed requests are unavailable
evidence, not a reason to retry in a loop.

No Search Console or App Store Connect performance aggregates, funnel, interviews,
or keyword-volume evidence are included. Keep rank, impressions, store conversion,
downloads, revenue, reviews, demand and crawler visits unknown until authorized
aggregate evidence supports a claim. Any opportunity needs a measurable outcome,
guardrail, counterevidence, and reversible next step before implementation.
