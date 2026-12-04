-- Immutable first LIVE measurement epoch per reviewed account; preserve pre-live evidence.
CREATE TABLE live_activation(account_id TEXT PRIMARY KEY,first_live_at TEXT NOT NULL,authorization_ref TEXT NOT NULL,generation INTEGER NOT NULL,staging_provider_json TEXT NOT NULL);
