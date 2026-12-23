-- price_written 是写入缓存的输入价格，只来自价目表，0 表示与输入价格相同。
ALTER TABLE models ADD COLUMN price_written REAL NOT NULL DEFAULT 0;
