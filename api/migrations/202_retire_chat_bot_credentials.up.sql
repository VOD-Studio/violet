-- 聊天 Bot 的外部接入面已停用，chat_bots 只作为自动账号的资料与启停状态。
-- token_hash、token_encrypted 两列与 chat_bot_command_catalogs 表不再读写，留给回滚窗口内的旧版本。
ALTER TABLE chat_bots ALTER COLUMN token_hash DROP NOT NULL;

DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE code = 'chat:bot-manage');

DELETE FROM permissions WHERE code = 'chat:bot-manage';

-- 不会再有后续更新的回复按中断显示，否则历史里一直是生成中。
UPDATE chat_messages SET bot_status = 'failed'
WHERE bot_status IN ('pending', 'thinking', 'streaming');
