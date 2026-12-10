CREATE TABLE db_usage_install (slot INTEGER PRIMARY KEY CHECK(slot = 1), id TEXT NOT NULL);
CREATE TABLE db_usage_daily (
    day TEXT NOT NULL, version TEXT NOT NULL, metric TEXT NOT NULL,
    total INTEGER NOT NULL, sent INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(day, version, metric)
);
