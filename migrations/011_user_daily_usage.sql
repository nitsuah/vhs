-- Per-user daily usage counters, so one account cannot use up shared AI scans
-- or provider lookup quotas. One row per UTC day, user and kind.
CREATE TABLE IF NOT EXISTS user_daily_usage (
  day      DATE NOT NULL,
  user_id  TEXT NOT NULL,
  kind     TEXT NOT NULL,
  used     INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, user_id, kind)
);
