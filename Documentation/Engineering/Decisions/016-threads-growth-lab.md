# ADR-016 — Account-scoped Threads Growth Lab

Status accepted for local implementation, 2026-12-23. CTO gpt-6-astra, engineering lead decision.

The existing Worker can publish reviewed posts and measure outcomes. Its weekly report has a proposed experiment and its generation path is disabled. A separate SaaS would require credentials, additional data transfers and potentially a subscription. Keeping the status quo would leave replenishment manual.

Extend the Worker with additive D1 tables for per-generation controls, private proposals, assignments, evidence, expiring conversations and an audit log. Use idle scheduled phases after publish priority. Only explicit exact-card approval can transfer a proposal to the account-bound reviewed queue. Existing pause, publication history, identity, quota, spacing, link, lease and ambiguity checks stay authoritative. Keep the 60/25/15 allocation in proposed inventory. Do not mix 24h and 72h samples. Require mature matched observations for experiment decisions, with uncertainty and attrition visible. Never infer acquisition from engagement.

Keep provider calls disabled by ZERO_COST. Use local creative tooling and bounded on-Worker statistical learning. No customer assets, personal data or credentials in models. Official discovery requires verified scope and opt-in. Reply suggestions have no delivery authority. Any separate reply transport must require explicit owner activation, current permissions, fresh target verification, atomic limits and irreversible dispatch fencing. No default changes to OAuth grants.

Validate populated migrations, isolation, races, stale approval, null metrics and low sample behavior, learning, retention, hostile inputs, UI and existing publisher regressions. Roll back by disabling Lab scheduling and reverting the Worker while retaining additive tables. Paid Workers is already authorized. No new spend. Production rollout, additional scopes, automatic public responses and any expansion beyond exact reviewed content remain separate owner decisions. Evidence comes from the read-only CTO decision and authenticated December 23 runtime audit. No iOS change or release approval.

## Approved rollout and private inference · December 23, 2026

Maksym subsequently approved PR, CI, merge, additive production migration, release and Level 3 private operation. Public posts and replies still require individual review. No billing changes or additional spend. CTO reviewed the extended architecture before implementation. The deployed dashboard matches the visual refresh branch, so preserve that baseline.

Use a separate Workers AI binding with one fixed model and aggregate-only inputs. Keep legacy remote AI blocked. Prefer a Free-plan hard stop where available. Veil has one dedicated Paid Worker, no other Worker bindings and no inference rows in four weekly account queries. On Paid, limit inference to an exclusive portion of the daily free allowance, with an atomic cross-generation ledger before each call. If exclusivity cannot be established or the allowance is exhausted, fall back to private editorial work. Never upgrade or buy credits. Keep untrusted output out of product claims, media identifiers, public transport and operational instructions. A failed or uncertain call retains its reservation. Rolling editorial mix is independent of test allocation. Persist weekly summaries and distinguish active assignments from observed results. Verified read scopes enable the existing audience inbox. No public sending grant.

Validate concurrency, denial, unsupported scopes, rollover, repeated and invalid outputs, weekly attribution, sampled account telemetry and actual production handoff only into private proposals. A deployment rollback retains additive history.
