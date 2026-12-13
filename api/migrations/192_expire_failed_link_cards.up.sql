-- 链接预览抓取链路补齐代理支持后，让此前因直连超时缓存的失败卡片立即可重抓。
UPDATE link_cards
SET expires_at = NOW()
WHERE status = 'failed' AND expires_at > NOW();
