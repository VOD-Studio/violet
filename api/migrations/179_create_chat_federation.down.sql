DROP TRIGGER chat_federation_profile_outbox ON users;
DROP TRIGGER chat_federation_read_outbox ON chat_read_positions;
DROP TRIGGER chat_federation_reaction_outbox ON chat_message_reactions;
DROP TRIGGER chat_federation_member_outbox ON chat_conversation_members;
DROP TRIGGER chat_federation_message_outbox ON chat_messages;
DROP FUNCTION chat_federation_local_profile();
DROP FUNCTION chat_federation_local_read();
DROP FUNCTION chat_federation_local_reaction();
DROP FUNCTION chat_federation_local_member();
DROP FUNCTION chat_federation_local_message();
DROP FUNCTION chat_federation_emit(TEXT, TEXT, TEXT, UUID, TEXT, JSONB, TEXT);
DROP TABLE chat_federation_outbox, chat_federation_invitations, chat_federation_applied,
    chat_federation_reactions, chat_federation_receipts, chat_federation_members, chat_federation_messages, chat_federation_rooms;
ALTER TABLE chat_user_settings DROP COLUMN allow_federated_dm, DROP COLUMN share_federated_read_receipts,
    DROP COLUMN share_federated_presence;
ALTER TABLE chat_conversation_members DROP COLUMN silenced_until;
ALTER TABLE users DROP CONSTRAINT chat_shadow_no_credentials, DROP COLUMN federation_id, DROP COLUMN federation_anonymized_at;

-- The old payload constraint must also accept rows redacted while federation was enabled.
UPDATE chat_messages SET message_type = 'text', content = '[已删除]'
WHERE deleted_at IS NOT NULL AND content = '' AND message_type IN ('text', 'tweet_share', 'music_share');
ALTER TABLE chat_messages DROP CONSTRAINT chk_chat_message_payload,
    ADD CONSTRAINT chk_chat_message_payload CHECK (
        (message_type = 'text' AND (length(btrim(content)) > 0 OR bot_status IN ('pending', 'thinking', 'failed')))
        OR message_type = 'image'
        OR (message_type = 'system' AND length(btrim(content)) > 0)
        OR (message_type = 'tweet_share' AND shared_tweet_id IS NOT NULL)
        OR (message_type = 'music_share' AND music_share IS NOT NULL)
    );
