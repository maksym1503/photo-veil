# ADR-020 · Recovery of private Studio contributions

Accepted 2026-12-31 after the CTO review. Recheck failed steps and input volume on 2027-01-07.

An ephemeral model returned JSON that failed the local contract. Its rejected
content was discarded. Logging raw responses would expose unnecessary data.
Keep ADR-018/019's private SQLite queue, calendar lock and provider reserves.
Align schema, prompt and validator. Record the offending field and constraint.
Allow one bounded correction of a known invalid response. A confirmed manual
retry binds to the failed attempt. Never automatically repeat an ambiguous dispatch,
completed contribution, owner decision or external action. Preserve each attempt.

A strategic panel can include up to ten analysts. For an old automatic discussion
with no successful steps, the owner can explicitly confirm a corrected plan
from the same text and evidence. Keep the earlier plan for audit. Preserve
ordinary small panels. Use business changes for daily agendas and keep
weekly and monthly strategic reviews. No new provider, cost or app changes.
Rollback restores the prior snapshot after draining active work.
