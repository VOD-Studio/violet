CREATE TABLE sites (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  key_hash      BLOB NOT NULL UNIQUE,
  enabled       INTEGER NOT NULL DEFAULT 1,
  hello         TEXT NOT NULL DEFAULT '{}',
  created_at    INTEGER NOT NULL,
  connected_at  INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE documents (
  rowid       INTEGER PRIMARY KEY,
  site_id     TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  id          TEXT NOT NULL,
  revision    TEXT NOT NULL,
  data        TEXT NOT NULL,
  updated_at  INTEGER NOT NULL,
  UNIQUE (site_id, id)
) STRICT;

CREATE TABLE functions (
  site_id   TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  data      TEXT NOT NULL,
  PRIMARY KEY (site_id, name)
) STRICT, WITHOUT ROWID;

CREATE TABLE call_log (
  id           TEXT PRIMARY KEY,
  site_id      TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  function     TEXT NOT NULL,
  user_id      TEXT NOT NULL DEFAULT '',
  risk         TEXT NOT NULL,
  arguments    TEXT NOT NULL,
  status       TEXT NOT NULL,
  message      TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL,
  finished_at  INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX call_log_site ON call_log (site_id, created_at DESC);
