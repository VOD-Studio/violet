CREATE TABLE todos (
  id          TEXT PRIMARY KEY,
  site_id     TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  owner       TEXT NOT NULL,
  content     TEXT NOT NULL,
  -- 截止日期，形如 2006-01-02，没有时为空。
  due         TEXT NOT NULL DEFAULT '',
  -- 完成的时间，没有完成时为 NULL。
  done_at     INTEGER,
  created_at  INTEGER NOT NULL
) STRICT;
CREATE INDEX todos_owner ON todos (site_id, owner, done_at);
