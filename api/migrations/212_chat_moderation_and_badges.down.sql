DROP TRIGGER IF EXISTS chat_federation_profile_outbox ON users;
CREATE TRIGGER chat_federation_profile_outbox AFTER UPDATE OF username, display_name, bio, avatar_url, deleted_at ON users
    FOR EACH ROW EXECUTE FUNCTION chat_federation_local_profile();

DROP FUNCTION IF EXISTS chat_federation_user_badges(BOOLEAN, TEXT, TEXT);

DROP TRIGGER IF EXISTS chat_federation_member_outbox ON chat_conversation_members;
CREATE TRIGGER chat_federation_member_outbox AFTER INSERT OR UPDATE OF left_at ON chat_conversation_members
    FOR EACH ROW EXECUTE FUNCTION chat_federation_local_member();

UPDATE chat_conversation_members SET role = 'member' WHERE role = 'admin';
ALTER TABLE chat_conversation_members DROP CONSTRAINT IF EXISTS chat_conversation_members_role_check;
ALTER TABLE chat_conversation_members ADD CONSTRAINT chat_conversation_members_role_check CHECK (role IN ('owner', 'member'));

ALTER TABLE chat_conversation_members DROP COLUMN IF EXISTS silenced_reason;
ALTER TABLE users DROP COLUMN IF EXISTS federation_badges;
