PRAGMA foreign_keys=ON;
CREATE TABLE settings (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);
INSERT INTO settings VALUES(1,'{"dailyVolume":7,"timezone":"America/New_York","pause":true,"monthlyBudgetMicros":10000000,"autoGenerate":false,"autoApprove":false,"model":"","mix":{"everyday":0.30,"humor":0.25,"story":0.20,"product":0.10,"question":0.15},"linkTarget":2}');
CREATE TABLE posts (
 id TEXT PRIMARY KEY, text TEXT NOT NULL, category TEXT NOT NULL, topic TEXT NOT NULL,
 hook TEXT NOT NULL DEFAULT '', style TEXT NOT NULL DEFAULT 'conversational', audience TEXT NOT NULL DEFAULT 'US adults 40–65+',
 scheduled_at TEXT NOT NULL, campaign_link TEXT, media_json TEXT NOT NULL DEFAULT '[]',
 model TEXT NOT NULL DEFAULT 'editorial-v1', quality_json TEXT NOT NULL DEFAULT '{}', content_hash TEXT NOT NULL UNIQUE,
 approved_hash TEXT, status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','approved','processing','publishing','published','ambiguous','failed','cancelled','missed')),
 container_id TEXT, children_json TEXT NOT NULL DEFAULT '[]', remote_id TEXT UNIQUE, permalink TEXT, published_at TEXT,
 attempts INTEGER NOT NULL DEFAULT 0, polls INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT NOT NULL DEFAULT '',
 lease_owner TEXT, lease_until TEXT, last_error TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX due_posts ON posts(status,scheduled_at,next_attempt_at);
CREATE TABLE credentials (id INTEGER PRIMARY KEY CHECK(id=1), user_id TEXT NOT NULL, username TEXT, token_cipher TEXT NOT NULL, issued_at TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE TABLE oauth_states (hash TEXT PRIMARY KEY, expires_at TEXT NOT NULL);
CREATE TABLE locks (name TEXT PRIMARY KEY, owner TEXT NOT NULL, until_at TEXT NOT NULL);
CREATE TABLE snapshots (id TEXT PRIMARY KEY, post_id TEXT NOT NULL REFERENCES posts(id), window_hours INTEGER NOT NULL, observed_at TEXT NOT NULL, metrics_json TEXT NOT NULL, UNIQUE(post_id,window_hours));
CREATE TABLE account_snapshots (id TEXT PRIMARY KEY, observed_at TEXT NOT NULL, metrics_json TEXT NOT NULL);
CREATE TABLE replies (id TEXT PRIMARY KEY, post_id TEXT NOT NULL REFERENCES posts(id), text TEXT NOT NULL, username TEXT, classification TEXT NOT NULL, suggestion TEXT, status TEXT NOT NULL DEFAULT 'review', observed_at TEXT NOT NULL);
CREATE TABLE ai_usage (id TEXT PRIMARY KEY, month TEXT NOT NULL, purpose TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, reserved_micros INTEGER NOT NULL, actual_micros INTEGER, input_tokens INTEGER, output_tokens INTEGER, created_at TEXT NOT NULL);
CREATE INDEX ai_month ON ai_usage(month);
CREATE TABLE events (id TEXT PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL, entity_id TEXT, code TEXT NOT NULL);
CREATE TABLE strategy_history (id TEXT PRIMARY KEY, at TEXT NOT NULL, mix_json TEXT NOT NULL, explanation TEXT NOT NULL);
CREATE TABLE reports (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, body_json TEXT NOT NULL);
CREATE TABLE acquisition (id TEXT PRIMARY KEY, start_date TEXT NOT NULL, end_date TEXT NOT NULL, campaign TEXT NOT NULL, metric TEXT NOT NULL CHECK(metric IN ('product_page_views','downloads','trial_starts','subscriptions','outbound_clicks')), value INTEGER, source TEXT NOT NULL, reported_at TEXT NOT NULL, suppressed INTEGER NOT NULL DEFAULT 0, UNIQUE(start_date,end_date,campaign,metric,source));
CREATE TABLE media (key TEXT PRIMARY KEY, sha256 TEXT NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, alt TEXT NOT NULL, approved INTEGER NOT NULL DEFAULT 0);
