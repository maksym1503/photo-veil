-- Verified Meta quota observations only. Advisory preparation cache, never a capacity reservation.
CREATE TABLE meta_quota (
 account_id TEXT PRIMARY KEY,
 generation INTEGER NOT NULL,
 used INTEGER NOT NULL CHECK(used >= 0),
 total INTEGER NOT NULL CHECK(total > 0),
 checked_at TEXT NOT NULL
);
