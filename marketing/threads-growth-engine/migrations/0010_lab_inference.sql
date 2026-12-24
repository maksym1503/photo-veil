-- Hard account-wide daily reservations. No credentials, audience excerpts or raw prompts.
CREATE TABLE lab_inference(
 day TEXT NOT NULL, slot INTEGER NOT NULL CHECK(slot BETWEEN 0 AND 4),
 scope TEXT NOT NULL, at TEXT NOT NULL, model TEXT NOT NULL,
 reserved INTEGER NOT NULL CHECK(reserved=190), status TEXT NOT NULL,
 finished TEXT, prompt_tokens INTEGER, completion_tokens INTEGER,
 idea TEXT, fingerprint TEXT UNIQUE, PRIMARY KEY(day,slot));
CREATE INDEX lab_model_recent ON lab_inference(scope,at DESC);
CREATE TABLE lab_weekly(
 scope TEXT NOT NULL, week TEXT NOT NULL, at TEXT NOT NULL, report TEXT NOT NULL,
 PRIMARY KEY(scope,week));
-- Optional discovery grants are read-only and bound to the reviewed credential's issuance.
CREATE TABLE lab_read_grants(
 scope TEXT PRIMARY KEY, credential_at TEXT NOT NULL, verified_at TEXT NOT NULL,
 grants TEXT NOT NULL);
