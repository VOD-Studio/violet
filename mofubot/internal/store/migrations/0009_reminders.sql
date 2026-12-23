-- 未读表示 MofuBot 主动写入、用户还没有看到的消息。
ALTER TABLE conversations ADD COLUMN unread INTEGER NOT NULL DEFAULT 0;

CREATE TABLE reminders (
  id               TEXT PRIMARY KEY,
  site_id          TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  owner            TEXT NOT NULL,
  -- 到时间后写入这段对话，它已经被删除时另开一段。
  conversation_id  TEXT NOT NULL,
  content          TEXT NOT NULL,
  repeat           TEXT NOT NULL,
  due_at           INTEGER NOT NULL,
  created_at       INTEGER NOT NULL
) STRICT;
CREATE INDEX reminders_due ON reminders (due_at);
CREATE INDEX reminders_owner ON reminders (site_id, owner, due_at);
