-- Conservative daily capacity ledger: ambiguous attempts keep their slot.
CREATE TABLE policy_slots (post_id TEXT PRIMARY KEY REFERENCES posts(id), policy_hash TEXT NOT NULL, local_day TEXT NOT NULL, acquired_at TEXT NOT NULL);
CREATE INDEX policy_day ON policy_slots(local_day);
