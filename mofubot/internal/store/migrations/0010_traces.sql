-- 回答过程只在站点开启记录时写入，对话删除时一起删除。聊天室的发言没有对话。
CREATE TABLE traces (
  id               TEXT PRIMARY KEY,
  site_id          TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  conversation_id  TEXT REFERENCES conversations(id) ON DELETE CASCADE,
  data             TEXT NOT NULL,
  created_at       INTEGER NOT NULL
) STRICT;
CREATE INDEX traces_site ON traces (site_id, created_at DESC);
CREATE INDEX traces_conversation ON traces (conversation_id);
