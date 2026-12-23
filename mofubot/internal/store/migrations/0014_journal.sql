-- admin 标记发言时是否为网站管理员。
ALTER TABLE chat_messages ADD COLUMN admin INTEGER NOT NULL DEFAULT 0;

-- MofuBot 用自己的账号写的日记与动态。slot 是这一篇的时间安排，每个只写一次。
CREATE TABLE journal (
  site_id     TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  slot        TEXT NOT NULL,
  kind        TEXT NOT NULL,
  -- status 为 running、done、skipped、failed 或 unknown，只有 failed 会重试。
  status      TEXT NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 1,
  content     TEXT NOT NULL DEFAULT '',
  message     TEXT NOT NULL DEFAULT '',
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (site_id, slot)
) STRICT, WITHOUT ROWID;
CREATE INDEX journal_recent ON journal (site_id, updated_at DESC);
