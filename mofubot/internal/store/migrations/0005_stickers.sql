CREATE TABLE stickers (
  id           TEXT PRIMARY KEY,
  hash         TEXT NOT NULL UNIQUE,
  mime         TEXT NOT NULL,
  data         BLOB NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  emotions     TEXT NOT NULL DEFAULT '[]',
  -- status 为 pending、approved 或 rejected，只有 approved 会被发送。
  status       TEXT NOT NULL,
  source       TEXT NOT NULL,
  -- note 是识别时发现的问题，供审核参考。
  note         TEXT NOT NULL DEFAULT '',
  uses         INTEGER NOT NULL DEFAULT 0,
  used_at      INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL
) STRICT;
CREATE INDEX stickers_status ON stickers (status, created_at);

-- 不属于某个网站的全局设置。
CREATE TABLE app_settings (
  key   TEXT PRIMARY KEY,
  data  TEXT NOT NULL
) STRICT, WITHOUT ROWID;
