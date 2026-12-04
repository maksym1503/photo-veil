-- Every final publish intent consumes an actual Eastern-day slot, including ambiguity.
CREATE TABLE publication_slots(post_id TEXT PRIMARY KEY REFERENCES posts(id),account_id TEXT,local_day TEXT NOT NULL,linked INTEGER NOT NULL CHECK(linked IN(0,1)),reserved_at TEXT NOT NULL);
CREATE INDEX publication_day_account ON publication_slots(account_id,local_day);
CREATE TABLE live_health(account_id TEXT PRIMARY KEY,inventory_notice_day TEXT,inventory_low INTEGER NOT NULL DEFAULT 0,inventory_count INTEGER NOT NULL DEFAULT 0,inventory_days REAL NOT NULL DEFAULT 0,inventory_checked_at TEXT);
CREATE INDEX posts_account_published ON posts(account_id,status,published_at);

ALTER TABLE posts ADD COLUMN ready_at TEXT;
CREATE TABLE insight_progress(post_id TEXT NOT NULL REFERENCES posts(id),window_hours INTEGER NOT NULL,metrics_json TEXT NOT NULL,observed_json TEXT NOT NULL,next_metric INTEGER NOT NULL,PRIMARY KEY(post_id,window_hours));
