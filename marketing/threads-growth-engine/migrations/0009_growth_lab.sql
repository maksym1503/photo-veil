-- Private workspace. No changes to existing approvals, slots, credentials or pause.
CREATE TABLE lab_config(
 scope TEXT PRIMARY KEY, version INTEGER NOT NULL, config TEXT NOT NULL);
CREATE TABLE lab_activity(
 id TEXT PRIMARY KEY, scope TEXT NOT NULL, at TEXT NOT NULL, action TEXT NOT NULL,
 reason TEXT NOT NULL, evidence TEXT NOT NULL, expected TEXT NOT NULL, actual TEXT);
CREATE INDEX lab_log ON lab_activity(scope,at DESC);
CREATE TABLE lab_runs(
 scope TEXT NOT NULL, day TEXT NOT NULL, at TEXT NOT NULL, strategy TEXT NOT NULL,
 experiments TEXT NOT NULL, trends TEXT NOT NULL, PRIMARY KEY(scope,day));
CREATE TABLE lab_cards(
 id TEXT PRIMARY KEY, scope TEXT NOT NULL, at TEXT NOT NULL, revision TEXT NOT NULL, fingerprint TEXT NOT NULL,
 payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'proposed', post_id TEXT UNIQUE REFERENCES posts(id),
 UNIQUE(scope,fingerprint));
CREATE UNIQUE INDEX lab_slot ON lab_cards(scope,at) WHERE status IN ('proposed','queued');
CREATE INDEX lab_supply ON lab_cards(scope,status,at);
CREATE TABLE lab_inbox(
 id TEXT PRIMARY KEY, scope TEXT NOT NULL, target TEXT NOT NULL, kind TEXT NOT NULL, at TEXT NOT NULL,
 expires TEXT NOT NULL, url TEXT NOT NULL, text TEXT NOT NULL, suggestion TEXT NOT NULL, member TEXT NOT NULL,
 revision TEXT NOT NULL, status TEXT NOT NULL, topic TEXT NOT NULL, remote_id TEXT, metrics TEXT, measured TEXT,
 UNIQUE(scope,target));
CREATE INDEX lab_inbox_expiry ON lab_inbox(expires);
CREATE INDEX lab_inbox_scope ON lab_inbox(scope,status,at);
CREATE TABLE lab_intents(
 account TEXT NOT NULL, target TEXT NOT NULL, day TEXT NOT NULL, at TEXT NOT NULL, member TEXT NOT NULL, copy TEXT NOT NULL,
 PRIMARY KEY(account,target));
CREATE INDEX lab_cap ON lab_intents(account,day);
