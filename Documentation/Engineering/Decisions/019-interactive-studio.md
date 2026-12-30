# ADR-019 · Interactive Studio OS

Accepted 2026-12-30 by Engineering Lead after the company_cto architecture gate.
Review on 2027-01-30 against incident, duplicate, coverage and budget records.

Maksym authorized local interaction, reporting setup for Veil and recurring
aggregate retrieval. The read-only dashboard in ADR-017 cannot persist a decision.
A hosted control plane would add cost, remote access and another data store.
Retain the single-user Mac, SQLite and launchd. Narrowly supersede GET-only with
a single validated, same-origin command endpoint. Require an explicit preview
and confirmation, fresh scope and transactional idempotency. Local processes
running as the user remain trusted. Never expose this port on the network.

Keep ADR-018's tool-free subscription worker and shared capacity checks. Persist
intent before dispatch. Specialists produce private assessments and deliverables.
A decision cannot change publishing, permissions, billing or releases. ADR-016
continues to govern all public actions.

Isolate Apple authentication in a fixed-app reporting client. Only the local
setup command may create the authorized ongoing and historical report requests.
Prefer a separate reporting credential when configured. Until then scheduled
retrieval is limited to fixed GET operations with the dedicated key, under
Maksym's explicit authorization. Never pass it to the web UI or models. Store
only source status, checkpoints and validated aggregates. Recheck asynchronous
reports and keep incomplete windows and currencies separate.

Verify actual deliveries, replay and denial paths, scheduler recovery, keyboard,
mobile and desktop acceptance. Roll back by stopping agents and restoring the
previous app snapshot and private backup. Apple report requests remain active.
