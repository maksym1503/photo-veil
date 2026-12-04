-- Sanitized account-scoped telemetry; no token, provider response, URL, or user payload.
CREATE TABLE provider_health (
 id INTEGER PRIMARY KEY CHECK(id=1),
 attempted_at TEXT, checked_at TEXT,
 window_start TEXT, window_end TEXT, account_day TEXT,
 valid INTEGER NOT NULL DEFAULT 0 CHECK(valid IN(0,1)),
 observation_state TEXT NOT NULL DEFAULT 'unavailable' CHECK(observation_state IN('unavailable','no_observations','observed')),
 sample_count INTEGER NOT NULL DEFAULT 0,
 observed_requests INTEGER, max_p99_ms REAL, errors INTEGER,
 statuses_json TEXT NOT NULL DEFAULT '{}', event_types_json TEXT NOT NULL DEFAULT '{}',
 last_sample_at TEXT, last_observed_p99_ms REAL,
 workers_requests INTEGER, d1_rows_read INTEGER, d1_rows_written INTEGER,
 storage_bytes INTEGER, max_database_bytes INTEGER, storage_databases INTEGER,
 incidents_json TEXT NOT NULL DEFAULT '[]', diagnostics_json TEXT NOT NULL DEFAULT '[]',
 lease_owner TEXT, lease_until TEXT
);
INSERT INTO provider_health(id) VALUES(1);
