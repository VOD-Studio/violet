-- 记录其他站点的成员是不是机器人，由对方站点声明。

ALTER TABLE users ADD COLUMN federation_is_bot BOOLEAN NOT NULL DEFAULT FALSE;

-- 边车从 0.1.4 起默认不让机器人加入跨站群。升级前就在互联的群由房主补发一次准入策略，之后互联的群在启用时上报。
SELECT chat_federation_emit('kizuna.room.access', f.room_id::text, f.federation_id, c.owner_id, gen_random_uuid()::text,
    '{"join_rule":"invite","listed":false,"bot_admission":true}', '本群允许邀请机器人')
FROM chat_federation_rooms f
JOIN chat_conversations c ON c.id = f.room_id AND c.kind = 'room'
JOIN chat_conversation_members m ON m.conversation_id = c.id AND m.user_id = c.owner_id AND m.left_at IS NULL
JOIN users u ON u.id = c.owner_id AND u.federation_id IS NULL AND u.is_active AND u.deleted_at IS NULL
WHERE f.role = 'owner' AND NOT f.read_only;
