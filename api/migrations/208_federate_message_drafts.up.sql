-- 记录对方消息的事务 ID，用来把草稿换成正式消息。不复用 txn_id：它在房间内唯一，而不同站点的事务 ID 可以相同。
ALTER TABLE chat_federation_messages ADD COLUMN remote_txn_id TEXT;
CREATE INDEX chat_federation_messages_remote_txn ON chat_federation_messages (room_id, remote_txn_id) WHERE remote_txn_id IS NOT NULL;
