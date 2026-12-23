-- 聊天窗口里生成的图片，随对话一起删除。
CREATE TABLE pictures (
  id               TEXT PRIMARY KEY,
  conversation_id  TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  mime             TEXT NOT NULL,
  data             BLOB NOT NULL,
  created_at       INTEGER NOT NULL
) STRICT;
CREATE INDEX pictures_conversation ON pictures (conversation_id);
