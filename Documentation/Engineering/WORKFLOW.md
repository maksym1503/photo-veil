# Engineering workflow

Maksym owns product, UX, priorities, budget, production release and irreversible
choices. The root coordinator owns routing and integration. This is a project-local
Codex instruction layer, not a service or an automatic release system.

## Smallest competent team

| Mode | Sequence | Gate |
| --- | --- | --- |
| FAST | Coordinator → relevant validation | No agents or ADR |
| STANDARD | Root as Lead → direct implementation or scoped Developer → separate Reviewer → validation | CTO only if architecture emerges |
| ARCHITECTURE | CTO → concise ADR → owner decision if required → Lead/Developer → Reviewer → QA → validation | Decision before large implementation |

A new feature can start STANDARD, then escalate if inspection reveals a new storage
format or privacy boundary. Contained persistence behavior using an existing contract
can stay STANDARD. Cloud sync, authentication, backend authorization, data ownership,
concurrency, new major dependencies/providers, CI/test design and app-wide state changes
are ARCHITECTURE. Changes to geometry/rendering *architecture* qualify; an isolated
math bug does not automatically require CTO.

Root acts as Lead; the named engineering_lead role is for a bounded planning or complex
implementation assignment, not an extra management layer. Child roles return assignments
to root rather than spawning. At most two child threads plus root; close completed
threads where supported, or reuse them without violating reviewer independence.
If the client has no close tool and finished threads still consume slots, reuse the
read-only CTO thread for independent review (it must not have implemented), and the
implementation thread for QA with explicit QA instructions. Report these actual roles
and pinned models; do not spawn a third child or describe a reused thread as fresh.
Run dependent steps sequentially. Never let two agents edit the same files. Never run
independent UI xcodebuild sessions concurrently on this host.

Delegate only when independence, complexity or review warrants it. Send objective,
acceptance criteria, owned files, constraints/ADR, relevant evidence and expected output.
Use a fresh targeted context instead of full conversation forks when changing models.
Return concise findings/evidence, not transcripts. A role is a responsibility, not a
requirement to create a new agent for every step. QA can be performed by the coordinator
for STANDARD work; ARCHITECTURE uses the QA role after review.

## Authority and escalation

- Developer → Lead: material scope growth, cross-system work, conflicting architecture,
  significant dependency. Stop affected edits; report evidence and smallest alternatives.
- Lead → CTO: architecture/security/privacy or data lifecycle changes, new provider,
  material cost, or repeated failures suggesting a wrong architecture. After two failed
  symptom fixes, reassess before a third; this is not permission to retry flaky tests.
- CTO → Maksym: paid service, owner registration, production credentials/signing,
  destructive migration, material privacy/product change, irreversible decisions or
  two reasonable product tradeoffs. Present a recommendation and concrete consequences.

Do authorized investigation and reversible preparation before asking for a decision.
Hold only dependent implementation/action. Existing explicit approval satisfies the
relevant gate. No approval is needed for routine technical choices. Root AGENTS.md
contains the owner action boundaries; they apply to all roles and tools.

## Architecture gate

Use Decisions/TEMPLATE.md only for ARCHITECTURE work. Root records CTO's decision;
CTO normally reads and advises, not implements. Status: proposed, accepted or superseded.
Technical decisions within delegated authority can be accepted by Lead after CTO review.
Owner-gated decisions remain proposed until explicit authorization is recorded. Link
superseded decisions. Keep the ADR roughly one page; include do-nothing/build-vs-buy
where viable. No ADR for ordinary features, fixes or every individual task.

## Review and evidence

Reviewer must be a separate agent that did not implement the change. Supply intent,
acceptance criteria, ADR and final diff; reviewer inspects actual code/tests, not only
implementation summaries. Return findings with severity and file references, or explicitly
state no findings plus validation gaps. No review edits. Implementer fixes findings;
reviewer rechecks the changed diff. Architecture drift blocks acceptance pending a decision.

Veil's CI lesson is to detect an architectural mismatch before spending days patching
symptoms. Deterministic PR coverage and real integration/system coverage answer different
questions. CI green is evidence, not the objective. Classify a failure as product,
test, infrastructure or unknown using the original logs/result bundle before acting.
Preserve failures and exact revision evidence. Apply the existing CI strategy, including
its bounded diagnostic rerun policy, without redesigning or enabling providers.
For another app, reuse these principles, not Veil's concrete test plans.

## Models and maintenance

As of CLI 0.180.0 the project default is gpt-6.2-sol medium. See
[Studio operations](../Studio/OPERATIONS.md) for the current tier matrix, review
envelope and local memory. ADR-001's catalog is historical. Check `codex debug models`
and `python3.11 scripts/validate_orchestration.py` before changing pins. Named agents
take precedence over overrides. The active root cannot switch models. If an assigned
model is absent, block that assignment and record the reason before selecting a
verified alternative. An L4 implementation needs an independent equally capable
reviewer, e.g. a different read-only CTO execution. Keep evidence of actual model
and effort separately from requested pins.

## Limits and bypass

Trusted project configuration applies to new local Codex sessions. This repository is
already trusted on the inspected machine. A selected UI/CLI model or existing session
can override/preserve the root model; instructions cannot switch an active parent model.
Start a new project session to pick up configuration. Higher-priority environment policy
can limit delegation or tools. When named roles aren't exposed, use explicit verified
model/effort plus that role file's instructions if available; disclose the fallback.
Do not claim independence when no separate reviewer can run.

Routing, owner boundaries, no nesting and file ownership are instruction policies, not
security enforcement. The CLI caps open child threads per session, not a universal
cross-process budget; root enforces the total tree limit. Read-only CTO/reviewer sandboxes
restrict filesystem writes, not every external connector. Existing host permissions remain
in force. The repository-security job checks revision evidence on PRs. It cannot authenticate agent identity.

For deliberate simple work say: “FAST: fix this typo; keep it in one agent.” This bypasses
ceremony, not owner boundaries or architecture gates. Completion reports distinguish tests
actually run from suggested checks, and list only genuine remaining owner actions.

Sources: [official custom agents](https://learn.chatgpt.com/docs/agent-configuration/subagents),
[configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference).
Installed diagnostics and the current account catalog take precedence over example names.
