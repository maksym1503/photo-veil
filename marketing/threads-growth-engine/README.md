# Vail Threads growth engine

Isolated TypeScript service with a seven-screen founder dashboard, 98 review drafts, runtime AI adapters, durable cloud job state, official Threads publishing/measurement, and explainable weekly learning. **The checked-in configuration is paused REVIEW mode. No live posts, provider registration, production deployment, paid calls or iOS changes have been made.**

## Try it locally

Requires Node 22.13+ (Node SQLite tests; developed on Node 25.3) and npm. From this directory:

```sh
npm ci
node scripts/local-setup.mjs
npm run migrate:local
npm run seed --silent > seed.local.sql
npx wrangler d1 execute growth --local --file seed.local.sql
npm run dev
```

Open http://localhost:8787. Click **Connect workspace** and copy the local `ADMIN_TOKEN` from ignored `.dev.vars`. It stays in page memory. This loads the actual local D1 calendar, including authenticated visual previews; empty analytics mean no provider data. No Meta/AI account is needed for review. `npm run check` runs TypeScript and deterministic tests. `npm run deploy:review` compiles a local deployment artifact without deploying. Optional `node scripts/media.mjs` puts the six reviewed assets into local R2 for delivery tests.

## What runs

- **Worker / cron:** one-minute durable D1 queue, atomic claims, retry timestamps, processing polls, stale-job handling, review approvals and independent live gates. UTC timestamps, Eastern wall-time planning using IANA DST. New schedules target 10 a.m.–9 p.m. ET with bounded jitter (7/day, configurable 1–10); the initial seed uses the same broad window with varied minutes. Missed slots over two hours old are marked missed instead of bursting after downtime. Published posts are at least 45 minutes apart; current Meta quota is checked.
- **Studio:** generated alternatives, editing, exact-revision approval, cancellation, rescheduling, registered-media selection and previews. Another tab changing a draft causes a conflict; refresh and review again. Initial drafts remain unapproved. Changes to schedule, text, media or link invalidate approval.
- **AI:** OpenAI Responses and Anthropic Messages adapters; explicit deployment model and verified price tuple, three candidates per slot, duplicate/similarity/opening/rule checks, bounded output and atomic spending reservations. Human review is the default; the optional separately owner-authorized deployment policy can approve eligible new drafts after a second budgeted critic pass; rule checks assist judgment and do not prove every factual claim. No provider keys are bundled. Automatic generation replenishes tomorrow's calendar when enabled; rejected candidates leave visible gaps for review. An unattended service does not depend on Codex.
- **Visual engine:** reproducible SVG→PNG educational cards, real approved Club Run app artwork with provenance, registered SHA-256 asset versions and alt text. Images are selected in Studio and verified again for publishing. No fabricated UI or customer photos. All six examples are in `public/media`; templates/builders and source provenance are in `content/`. New marketing media must be locally reviewed, registered, and uploaded; runtime LLM output cannot invent or upload app UI.
- **Meta:** OAuth state/cookie, long-lived encrypted credentials, expected account identity, refresh/expiry checks, text/image/carousel containers and processing status, publishing quota, replies and insights. Ambiguous irreversible requests are blocked for reconciliation, never blindly retried.
- **Learning:** individual 24h/72h snapshots, separate acquisition evidence, 72h category scoring with a 500-impression prior, minimum 8 observations/category and 40 overall, capped outlier influence, weekly bounded allocation and retained rationale. Reports show winners/losers, dimensional breakdowns and proposed experiments. Observational correlations are not causal proof. Low sample sizes keep the starting mix.
- **Replies:** own-post monitoring, six classes and editable suggestions; approval means ready for **manual response**. This version has no automatic reply publishing or unsolicited outreach.

## Read and review

- [14-day calendar](content/calendar.md): December 2–15, 2026; 98 drafts, category counts 29/25/20/10/14, 28 actual App Store links. Seed prose was authored in this Codex session and refined editorially; it is not presented as output from a connected paid runtime model. This is a fixed initial review calendar; reschedule elapsed dates before approval.
- [Media provenance](content/media-provenance.json) and [visual review](content/evidence/media-review.png).
- [Architecture decision](docs/ADR-001.md), [setup and deployment](docs/SETUP.md), [operations](docs/RUNBOOK.md), [costs and credentials](docs/COSTS.md), [API reference](docs/API.md), [security and QA](docs/SECURITY-QA.md), [official source contracts](docs/SOURCES.md).

## Activation boundary and limits

Cloud accounts, billing, production credentials, publicly retrievable media and live publishing require owner authorization. Review deployment is prepared, not activated. Live additionally requires `MODE=LIVE`, `LIVE_PUBLISHING=true`, a nonempty `OWNER_LIVE_APPROVAL` reference, an expected Threads account ID, HTTPS origin, connected unexpired credentials, unpaused settings and an approval for each exact draft. The UI and AI cannot change those deployment gates. An approved queue runs with the laptop off. By default generated drafts wait for human review; optional deployment-only autonomous approval requires separate owner consent, strict eligibility, a second critic pass and atomic daily capacity. It has not been enabled or verified with real providers.

Actual OAuth, permissions, Meta media ingestion/publishing and Apple attribution remain real-connection acceptance steps. Apple campaign reporting may be delayed or privacy-suppressed; no installs are inferred from clicks or engagement. Dashboard acquisition imports are owner-supplied App Store Connect evidence, not an automatic App Store Connect connector. No changes were made to native app analytics, production customer data or existing CI/release workflows. This marketing PR does not grant merge or release approval.
