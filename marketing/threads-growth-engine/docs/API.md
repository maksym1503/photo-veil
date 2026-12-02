> Growth 2.0 update (December 2): ADR-002 supersedes paid generation/R2/7-post assumptions below. Current operation uses zero-cost guards, static media, 3/day (max5), account-bound approvals and versioned exchange. See SETUP.md, FREE-OPERATIONS.md and GROWTH2-ACCEPTANCE.md. The retained text records v1 behavior/evidence where explicitly historical.

# Dashboard API

All `/api/*` and `/media/*` require `Authorization: Bearer <ADMIN_TOKEN>`. No CORS or cookie admin authentication. JSON mutation bodies require `Content-Type: application/json`. Credential ciphertext is never returned. Errors contain safe codes. Public static routes are exactly `/`, `/index.html`, `/app.js`, `/styles.css`; other paths do not fall through to assets.

| Route | Behavior |
| --- | --- |
| GET `/health` | Basic service/mode only |
| GET `/api/state` | Actual D1 rows: posts including exact `revision`, replies, snapshots, media, settings, strategy, reports, health, acquisition, usage, account and sanitized connection |
| POST `/api/posts/:id` | `{action,expected_revision,text?,scheduled_at?,media_json?}`; action approve/edit/postpone/cancel. Every mutation compares displayed revision + stored fields atomically; 409 refresh conflict. Edit clears prior approval/container/lease. Schedule ISO UTC in future. Media must match registered digest. |
| PUT `/api/settings` | Partial dailyVolume 1–10, pause, autoGenerate, monthlyBudgetMicros 0–100m, model (deployment-priced model only), linkTarget 0–3. Patches only supplied fields. Auto-approval always off. |
| POST `/api/generate` | `{days:1}` (max2); configured paid runtime candidate pipeline, unapproved drafts. Fills future gaps only. |
| POST `/api/tick` | Runs same guarded scheduler as cron. Review/pause prevents publishing. |
| POST `/api/oauth/start` | Returns official authorization URL and short-lived HttpOnly session cookie |
| GET `/oauth/callback` | Session-bound state + code exchange, expected account identity check |
| DELETE `/api/connection` | Atomically pause and delete encrypted credentials/OAuth states |
| POST `/api/reconcile/:id` | Check ambiguous container + exact own-post match, never publish/requeue; unresolved needs operator |
| POST `/api/replies/:id` | `{action:'suggest'}` or `{action:'approve',text?}`. Approved text is ready for manual response; no remote reply creation. |
| GET `/api/report` | Latest weekly report or null |
| POST `/api/acquisition` | Owner-supplied verified export row; explicit report source, no estimated installs |
| GET `/media/:key` | Authenticated local reviewed asset preview |
| GET `/delivery/:key` | Temporary signature + digest/expiry, approved registered R2 only, requires live gates and unpaused settings |

Example authorized acquisition JSON (illustrative schema; do not import illustrative values as real evidence):

```json
{"start_date":"2026-12-01","end_date":"2026-12-07","campaign":"owner-campaign-token","metric":"downloads","value":null,"suppressed":true,"source":"App Store Connect export: <actual evidence filename>"}
```

Supported metrics: `product_page_views`, `downloads`, `trial_starts`, `subscriptions`, `outbound_clicks`. Source must start `App Store Connect export:` and identify the actual supplied report. Null is required for privacy-suppressed rows. Same campaign/period/metric/source replaces that row; overlapping periods must be compared separately. Import does not independently authenticate Apple exports. Threads account `clicks` is collected separately when available and never substituted for installs.

## Growth 2.0 contract

`GET /api/state` returns30 recent posts plus `postPagination`; `GET /api/posts/page?offset=30&generation=N` requires the unchanged explicit account generation. The browser derives a displayed revision as SHA256 of UTF-8 `JSON.stringify([text,media_json,scheduled_at,campaign_link,account_id??null])`; the server independently recomputes/checks it on every mutation. No approval authority is delegated to the client.

Exchange: POST `/api/exchange/import` accepts the strict version1 JSON schema; GET `/api/exchange/export?format=json|md` returns compact scoped actual measurements. Account actions: POST `/api/accounts/confirm`, POST `/api/accounts/switch`, DELETE `/api/connection`. Launch: GET `/api/launch/preview?launch_date=YYYY-MM-DD&daily_volume=3`, then explicit POST `/api/launch` with expected_generation. Imported or rescheduled content is always unapproved. See DOT-INTEGRATION.md for full schema and examples.

Zero-cost settings cap daily volume at5 and forbid nonzero AI budget, model or auto-generation activation. `/api/generate` returns403 even with credentials. `/privacy` and `/data-deletion` are public prepared notices; dashboard/API/media remain authenticated. Real live delivery additionally requires existing live gates and a signed registered digest. Automatic paid-critic approval is disabled.
