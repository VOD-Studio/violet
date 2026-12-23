-- 长期记忆按网站与用户隔离，任何查询都必须同时带上两者。
CREATE TABLE memories (
  id            TEXT PRIMARY KEY,
  site_id       TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  owner         TEXT NOT NULL,
  kind          TEXT NOT NULL,
  content       TEXT NOT NULL,
  importance    INTEGER NOT NULL,
  -- entities 是内容涉及的人、事、物，共享同一实体的记忆互相关联。
  entities      TEXT NOT NULL DEFAULT '[]',
  vector        BLOB,
  vector_model  TEXT NOT NULL DEFAULT '',
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  recalled_at   INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX memories_owner ON memories (site_id, owner);

CREATE TABLE memory_owners (
  site_id   TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  owner     TEXT NOT NULL,
  enabled   INTEGER NOT NULL DEFAULT 1,
  profile   TEXT NOT NULL DEFAULT '',
  -- learned 是已经整理过的最后一条消息。
  learned   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (site_id, owner)
) STRICT, WITHOUT ROWID;

-- 较早的消息整理成摘要，summary_until 之后的仍以原文交给模型。
ALTER TABLE conversations ADD COLUMN summary TEXT NOT NULL DEFAULT '';
ALTER TABLE conversations ADD COLUMN summary_until INTEGER NOT NULL DEFAULT 0;
