# Studio OS operations

Read [baseline](AUDIT.md) and [ADR-017](../Engineering/Decisions/017-studio-operations.md).
Veil's vision, constraints and release gates live in README. Architecture, ADRs, QA and CI
retain their existing owners. Private priorities are the working roadmap. Use the latest
decision per ID. Reopen only with new evidence. Record failures as issues with a lesson,
workflow fix and owner. Keep creative assignments, publication and measurements in Lab D1.

## Starting and closing a task

Root represents Director, PM and Lead unless explicitly delegated. Use [the role registry](../../studio/roles.json)
for required inputs, authority, acceptance outputs, evidence, escalation and access. An agent
field is a specialization default. It grants no permissions. The root handles interactive management
and assigns the smallest set of independent workers. Avoid concurrent edits and nested calls.

1. Read `python3.11 studio/studio.py show priority`, then decision, issue and task as needed.
   Define objective, measurable criteria and non-goals. Keep raw reports out of the model.
2. Run `python3.11 studio/policy.py --route '{"complexity":3,"scopes":["feature","ui"]}'`.
   Score complexity, finance, architecture, privacy (including security and auth),
   irreversibility, creativity, reasoning, resources and failures from 0 to 4.
   Zero means absent. Higher values elevate the floor. Declare commerce for payments,
   architecture for cross-system changes, privacy for trust boundaries and release for distribution.
   Scope tags also drive required reviews. A small visual adjustment still needs a render.
3. For significant tasks use `python3.11 studio/studio.py record task` with JSON on stdin.
   Supply id, title, objective, criteria and facts (the routing object). Record actual assignments
   and handoffs via `record event` with fields in [memory.py](../../studio/memory.py).
   Provide observed effort, timing in seconds, role, requested and observed model, rationale,
   evidence, stage, outcome, actor, task, executor kind and a session reference. Use
   unavailable explicitly where unobservable. Session references in the usage projection are
   the first 16 hex digits of SHA-256 of the session identifier. Shared session durations
   and token counts must only be counted once. Never copy a session transcript.
4. Ask CTO before architecture work, write ADR, resolve owner gates. Assign design before UI.
   Implement, then request independent review of actual changes. Send changes requested
   back with finding, reproduction, location and desired behavior. Preserve rejected revisions.
   Recheck after fixes, run targeted QA, verify final renders and language. The Director
   closes only after the Lead checks the latest required verdicts. Use QUEUED for work
   awaiting this Mac, FAILED for execution errors and ESCALATED for reassignment.
5. For a PR run `python3.11 studio/policy.py --base origin/main --inspect` on committed code.
   Use [review.json](../../studio/review.json) as the envelope format. Replace it for the new base,
   include every inferred and declared scope, named implementers and their session references.
   Store one row per actual independent verdict including the exact digest, rationale/evidence
   references, model, observed effort and session. Use only sanitized, publication-safe summaries.
   The final gate disposition must be APPROVED. NOT_APPLICABLE only covers optional checks.
   For an owner release gate use kind owner, actor Maksym and an explicit authorization reference.
   A review file cannot confer authority to merge, publish, spend or use credentials.
6. Commit only the envelope after review. Run the same command without --inspect.
   CI checks both parent trees of the PR merge ref, including file names, modes and blobs.
   Any covered tree or base change invalidates prior approvals. Diff heuristics cannot
   determine intent in all paths. Root adds semantic scopes. The gate cannot authenticate
   authors, session identity, screenshot contents, or protect against changes to the gate
   itself. Main has no required human review rule. No branch protection changes were made.

## Model routing

| Tier | Requested profile | Typical assignment |
|---|---|---|
| L0 | No model | Script, mechanical check |
| L1 | gpt-6-luna low | Isolated routine copy |
| L2 | gpt-6-luna medium | Bounded development or QA |
| L3 | gpt-6.2-sol high | Difficult implementation or investigation |
| L4 | gpt-6.3-astra high | Critical decision, CTO, equally capable independent review |

The active root retains its client selection. New CLI sessions default to gpt-6.2-sol medium.
Native TOML roles override requested profiles. Use a fresh targeted context at a verified
tier when needed. Terra medium specializes in visual evidence. Use the CTO profile for
independent L4 review when it did not implement. Validate model/effort with
`python3.11 scripts/validate_orchestration.py`. Check role availability in the actual client.
If a role fails discovery, `python3.11 studio/specialist.py designer '...'` runs one explicit
read-only local CLI assignment from the pinned file. Attach synthetic captures with --image.
Record it as a CLI specialization. Match the observed turn_context before claiming an effective
model. This consumes interactive subscription usage. Never run it unattended.
On absence or unsupported effort, stop that assignment, report the mismatch and record
a verified alternative before proceeding. After one failed bounded approach diagnose
and promote. Two failures require CTO reassessment. No repeated cheap retries.

## Local service and data

On an already authorized Mac with Python 3.11+, gh, asc, codex, Node and existing Growth
Lab dependencies, run `python3.11 studio/install.py install` from a reviewed checkout.
This snapshots code, read-only Wrangler config and dependencies outside the checkout.
Reinstall deliberately after changes. Two launch agents serve the dashboard and check
the Warsaw calendar every quarter hour and at login. Daily operations start at 08:00,
the executive review on Monday at 09:00 and business strategy on the first at 10:00.
A logged-in Mac catches up after sleep. Eligibility begins on the installation date. Every delayed review shows actual observation dates. launchd coalesces
missed triggers. Studio queues slots by civil date under an exclusive lock, then works
on a single meeting per tick. Existing Cloudflare publishing continues independently.

### Real meetings

[ADR-018](../Engineering/Decisions/018-local-council.md) separates collection receipts
from AI records. Inspect `show councils`, `show actions`, `show apple` or the dashboard.
Run `python3.11 studio/studio.py meet weekly` for one additional review per day.
The same command resumes that slot. For a schedule check use `tick`. Only a completed
resolution with saved actions counts as a meeting. The daily agenda uses four independent
assessments, a data challenge and a resolution. The other agendas use 12 blind calls,
six independent challenges of the original proposals and marketing plan, then a Director.
Only the synthesizer sees all challenges. Prior commitments and sanitized evidence
are frozen at first dispatch. Read [product sources](DISCOVERY.md) and
[Apple access and imports](APPLE.md). The ranking uses estimated impact × confidence
divided by effort. No measured reach means no RICE reach input.

Each invocation uses the installed Codex CLI in an empty temporary folder, ephemeral
mode, ChatGPT login, a minimal environment, disabled execution host, no browser,
plugins, shell, memories, child agents or user configuration. Evidence may include
locally entered decision summaries, issue IDs, release hypotheses and action outcomes.
Keep all such fields provider-safe. No raw photos, review text, audience IDs, source
text, tool output, prompts or reasoning belong in them. Subscription calls transmit
the brief to Codex. Individual calls share a provider and can share model families.
The JSON event stream reports session and usage, but does not attest the served model.
No skill invocation is inferred from a job title. The calendar never edits a checkout.

The private optional `limits.json` in the Veil data directory accepts integer overrides.
Defaults are `{"primary":84,"secondary":78,"callsPerDay":32,"callsPerTick":22,"tokensPerDay":450000}`.
Primary and secondary are upper used percentages at dispatch, capped at 90. Other values
can only reduce these defaults. Zero calls pauses inference. Windows must be fresh,
Plus ordinary usage available and the credits balance zero. A missing signal pauses
dispatch. The token threshold counts reported input and output, including cached input
once. It cannot predict an in-flight call or other sessions. Inspect a blocked slot
before `python3.11 studio/studio.py resume YYYY-MM-DD/weekly`. This explicitly acknowledges
an uncertain attempt. A failed stage escalates once. Two failures require reassessment.
Completed steps are retained. Quota deferrals resume automatically. Unknown usage
reserves the remaining daily allowance until Warsaw midnight. No paid fallback.

Action history lives in Decision journal. Given an explicit owner decision or evidence
of execution, use `python3.11 studio/studio.py action ACTION_ID` with JSON on stdin,
for example `{"status":"Approved","note":"Owner decision reference"}`. Use the real
reference. An action status never grants permission to merge, release or spend.
Owner questions keep their own references across meetings. Repeated questions
append evidence to the same decision. Reconsider a settled decision only with
fresh evidence. Internal synthesis records the private brief. A specialist's
next independent assessment can return up to three assigned written briefs.
Only the written document is then recorded as implemented. A checklist cannot
complete an actual test, deployment, release or change of permissions. A chosen hook passes to the local Lab
planner and its version-1 exchange validator. Candidate times are illustrative.
The package is unreviewed and has no destination. No calls to the Worker preview,
replenishment, import or publication endpoints are made. Private selection and public
exposure are distinct. A later account cohort cannot demonstrate exposure or causation.

`python3.11 studio/studio.py sync` refreshes aggregates. The web refresh button only reads
the local projection. Use `show meeting`, `show signals` or `show due` for diagnostics.
Adapters read existing credentials through installed clients, retain last successful results
on failure and never modify remote services. The CLI has wider access than the adapter.
Local HTTP is for a trusted single-user Mac. Any process on this Mac can read loopback.
Do not expose the port through a tunnel, network binding or CORS. Treat data as untrusted text.
One endpoint, POST `/command`, accepts same-origin JSON with a per-process
token, a unique request ID and a validated operation. The UI previews a bounded
plan before confirmation. Confirmation checks the digest and the current owner
record under a SQLite write transaction. Duplicate confirmations return stored
status. Only a fixed worker can start. Analysis runs in the isolated subscription
environment under the shared meeting limits. A discussion uses separate calls.
Queued, blocked, delayed or failed work cannot count as completed. After a
restart, reconcile interrupted calls before assigning them again. A new plan
requires a new request. Local program access as the Mac user remains trusted.
Images in the Founder profile are cropped and kept in this browser only.

Inbox approval authorizes a private specialist brief about the exact proposal.
Delegation creates an assignment. A change request keeps the proposal open.
Rejection records the stated reason. Postponement records a new date up to
90 days ahead. A private brief cannot execute a release, payment, account
change or publication. Review evidence in the journal and use the existing
separate owner gates before external execution. See [Apple reporting](APPLE.md)
for credentials, report timing, definitions and the aggregate import fallback.
Use **only** approved aggregate values, references and synthetic PNGs in the private evidence
folder. Do not copy prompts, raw logs, review text, audience data, images from users or secrets.

Private SQLite lives under `~/Library/Application Support/StudioOS/Veil`. Calendar collection receipts
expire after 730 days. AI meetings and action history persist in the private database. Signals are replaced, project-only session metadata covers up to
30 daily folders with a 100 MB per-session cap. Session totals use the latest observed model.
The scan can miss sessions and spans across dates. Subscription windows are backend values.
API billing, actual Neurons and exhaustion time have no verified feed. D1 reservations
are a ceiling. Historical GitHub activity is limited to 50 entries per query. Subscription capacity is verified per call. The existing Workers Paid base is documented as $5/month.
No new services, tracking, paid requests or recurring charges.

Use `record release` with id, confirmed date, source, hypothesis, metric and goal per
comparison window. Use `record metric` with date, source, metric and numeric daily value.
Use consistent units and additive measures. Only use unsuppressed data. Launch day is
excluded. Match 7/14/30 complete days for the same metric and source. Inspect differences
alongside campaign and availability changes. These comparisons cannot establish causation.
Keep report access distinct from dataset readiness. Never use Apple creation dates as launches.

Run `python3.11 studio/studio.py backup` to replace the single local recovery copy.
`python3.11 studio/install.py stop` unloads both services and keeps private data.
With services stopped, restore a verified previous.sqlite to studio.sqlite after preserving
the current file. Manual records and evidence persist until the owner deletes them.
For permanent removal stop both services then delete the private Veil directory with
owner authorization. No remote database or publisher rollback is involved.

## Checks

Run `python3.11 -m unittest discover -s studio` and the orchestration validator.
Optional local Chrome and Playwright check with `node studio/browser.cjs` against
the running service. Set STUDIO_CAPTURE to an approved private directory to save
captures. Keep them out of Git. The prototype is browser-only and grants no iOS acceptance.

Use stage names matching the gate keys (cto, review, privacy, commerce, language,
design, qa, owner). A closure event with COMPLETED requires every applicable latest
verdict to be APPROVED on the closure digest. Assign design evidence with the images
list, and implementation events with stage implementation or prototype. History
describes the recorded revision. Always verify the candidate again using policy.py.
The screenshot script checks installed assets against Git HEAD and writes an evidence
manifest with revision and PNG digests when STUDIO_CAPTURE is set.
