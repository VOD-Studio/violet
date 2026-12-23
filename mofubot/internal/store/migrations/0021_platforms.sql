-- 网站以外的聊天平台账号。config 与 state 含有密钥，加密保存。
CREATE TABLE platforms (
  id          TEXT PRIMARY KEY,
  site_id     TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  name        TEXT NOT NULL,
  enabled     INTEGER NOT NULL,
  -- 谁可以私聊：all、linked 或 none。
  direct      TEXT NOT NULL,
  groups      INTEGER NOT NULL,
  config      TEXT NOT NULL,
  -- 收到哪里了等由平台决定的内容，重启后接着用。
  state       TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
) STRICT;

-- 平台上的人与网站用户的对应关系，由本人用验证码建立。
CREATE TABLE platform_links (
  platform_id  TEXT NOT NULL REFERENCES platforms(id) ON DELETE CASCADE,
  person       TEXT NOT NULL,
  name         TEXT NOT NULL,
  -- 网站用户，写法与长期记忆的 owner 相同。
  owner        TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (platform_id, person)
) STRICT;
CREATE INDEX platform_links_owner ON platform_links (owner);
