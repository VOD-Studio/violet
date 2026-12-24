-- spare_keys 是加密的 JSON 数组，保存来源在 api_key 之外的其他密钥。
ALTER TABLE providers ADD COLUMN spare_keys TEXT NOT NULL DEFAULT '';
