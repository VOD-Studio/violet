-- 网站撤销的身份令牌。令牌本身很快过期，过期后的记录会被清除。
CREATE TABLE revoked_identities (
  site_id     TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  token_id    TEXT NOT NULL,
  revoked_at  INTEGER NOT NULL,
  PRIMARY KEY (site_id, token_id)
) STRICT, WITHOUT ROWID;
