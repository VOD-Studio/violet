-- price_cached 是命中缓存的输入价格，0 表示与输入价格相同。
ALTER TABLE models ADD COLUMN price_cached REAL NOT NULL DEFAULT 0;
-- price_listed 为 1 时价格来自公开价目表，会随它更新；管理员改过之后为 0。
ALTER TABLE models ADD COLUMN price_listed INTEGER NOT NULL DEFAULT 0;
