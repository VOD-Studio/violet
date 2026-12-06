-- 176: MCP 访问令牌（PAT）支持密文落库以供后台随时查看
-- token_hash 继续负责鉴权比对；新增可空可逆密文列，让持有人可按需取回明文。
-- 存量行为 NULL：建表时未存明文，解不出来，需重新创建令牌后才可查看。
ALTER TABLE api_tokens ADD COLUMN token_encrypted TEXT;
