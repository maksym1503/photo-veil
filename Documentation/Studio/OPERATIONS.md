# Studio OS operations

Read [baseline](AUDIT.md) and [ADR-017](../Engineering/Decisions/017-studio-operations.md).
Veil's vision, constraints and release gates live in README. Architecture, ADRs, QA and CI
retain their existing owners. Private priorities are the working roadmap. Use the latest
decision per ID. Reopen only with new evidence. Record failures as issues with a lesson,
workflow fix and owner. Keep creative assignments, publication and measurements in Lab D1.

## Starting and closing a task

Root represents Director, PM and Lead unless explicitly delegated. Use [the role registry](../../studio/roles.json)
for required inputs, authority, acceptance outputs, evidence, escalation and access. An agent
field is a specialization default. It grants no permissions. The root handles management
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
the Warsaw calendar hourly on the hour and at login. Daily 08:00, Monday 09:00 and
first day 10:00. Start is recorded by installation day. No catch-up before that date.
The most recent 32 calendar days are eligible. Multiple overdue slots use the actual
collection date, never reconstructed history. A file lock excludes concurrent sync and
SQLite uniquely keys each slot. All calendar contributions are deterministic functions.
Use `record meeting` for real human or interactive agent follow-ups. No agent dialogue
is synthesized. The existing five-minute Cloudflare Cron continues while the Mac sleeps.

`python3.11 studio/studio.py sync` refreshes aggregates. The web refresh button only reads
the local projection. Use `show meeting`, `show signals` or `show due` for diagnostics.
Adapters read existing credentials through installed clients, retain last successful results
on failure and never modify remote services. The CLI has wider access than the adapter.
Local HTTP is for a trusted single-user Mac. Any process on this Mac can read loopback.
No public binding, tunnels, CORS or web mutations. Treat data as untrusted text.
Use **only** approved aggregate values, references and synthetic PNGs in the private evidence
folder. Do not copy prompts, raw logs, review text, audience data, images from users or secrets.

Private SQLite lives under `~/Library/Application Support/StudioOS/Veil`. Calendar records
expire after 730 days. Signals are replaced, project-only session metadata covers up to
30 daily folders with a 100 MB per-session cap. Session totals use the latest observed model.
The scan can miss sessions and spans across dates. Subscription windows are backend values.
API billing, actual Neurons and exhaustion time have no verified feed. D1 reservations
are a ceiling. Historical GitHub activity is limited to 50 entries per query. No background
AI subscription is assumed. The existing Workers Paid base is documented as $5/month.
No new services, tracking, paid requests or recurring charges.

Use `record release` with id, confirmed date, source, hypothesis, metric and goal per
comparison window. Use `record metric` with date, source, metric and numeric daily value.
Use consistent units and additive measures. Only use unsuppressed data. Launch day is
excluded. Match 7/14/30 complete days for the same metric and source. Inspect differences
alongside campaign and availability changes. These comparisons cannot establish causation.
No sales vendor input or Analytics access is assumed. Never use Apple creation dates as launches.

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
