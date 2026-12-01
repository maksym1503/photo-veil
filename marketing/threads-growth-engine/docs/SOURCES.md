# Verified source contracts

Consulted December1,2026. Runtime contracts can change: real integration acceptance and periodic API maintenance remain required. Only official Meta API endpoints are used; no browser posting/scraping, keyword discovery or unofficial API fallback.

| Contract | Official reference | Implemented boundary |
| --- | --- | --- |
| Text/image/carousel create then publish; max500 text, up to20 children | https://developers.facebook.com/documentation/threads/posts | UTF-8 byte limit is conservative for text; media20; persist containers/poll before publish |
| API app/publishing quota | https://developers.facebook.com/documentation/threads/overview | Fetch current `threads_publishing_limit` quota/config, respect errors |
| OAuth code exchange | https://developers.facebook.com/documentation/threads/get-started/get-access-tokens-and-permissions | Official threads.com OAuth; session-bound state, server exchange, expected account |
| Long-lived tokens | https://developers.facebook.com/documentation/threads/get-started/long-lived-tokens | Server exchange/refresh; expiry check, encrypted persistence |
| Container status | https://developers.facebook.com/documentation/threads/troubleshooting | FINISHED/IN_PROGRESS/ERROR/EXPIRED/PUBLISHED; bounded minute probes |
| Own post/account insights | https://developers.facebook.com/documentation/threads/insights | Separate metrics; unavailable null, lifetime snapshots |
| Own replies | https://developers.facebook.com/documentation/threads/retrieve-and-manage-replies/replies-and-conversations | Bounded paginated top-level own-post replies, human suggestions |
| Apple campaigns | https://developer.apple.com/help/app-store-connect-analytics/acquisition/campaign-links | Actual App Store URL, genuine pt/ct/mt from supplied link, no estimated installs |
| Apple privacy thresholds | same campaign reference | Reporting may require minimum five metric events/first-time download eligibility and delayed availability; retain suppressed null rather than zero |
| D1 prepared statements/transactions | https://developers.cloudflare.com/d1/worker-api/prepared-statements/ | Bound SQL, conditional RETURNING, transactional batch for disconnect |
| OpenAI Responses | https://developers.openai.com/api/reference/resources/responses/methods/create | JSON output, max output, usage, store=false |
| Anthropic Messages | https://platform.claude.com/docs/en/api/messages/create | Official Messages endpoint, version header, max_tokens, usage |

Product facts were cross-checked against repository README, `Sources/PhotoVeil/MetadataSafeJPEG.swift`, `Watermark.swift`, canonical Club Run `APPROVAL.md`, `REVIEW.md` and `source/layout.json`. App Store public URL comes from approved production publication evidence: https://apps.apple.com/us/app/blur-watermark-metadata/id6822230720 . Metadata Remove is a user-selected output policy; originals remain unchanged. Automatic face/plate detection is fallible. Approved artwork depicts genuine native captures with synthetic marketing examples. No extra features, security guarantees, testimonials or trial/pricing promises are inferred.
