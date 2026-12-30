-- 213: 按时间清理过期聊天事件用的索引，没有它每小时都要扫全表

CREATE INDEX idx_chat_events_created_at ON chat_events(created_at);
