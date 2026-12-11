CREATE OR REPLACE FUNCTION chat_federation_local_profile() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    data JSONB;
BEGIN
    IF NEW.federation_id IS NOT NULL THEN RETURN NEW; END IF;
    IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
        -- Peers can retain messages and profiles after the member leaves or the room is archived.
        IF EXISTS (
            SELECT 1 FROM chat_conversation_members m JOIN chat_federation_rooms r ON r.room_id = m.conversation_id
            WHERE m.user_id = NEW.id
        ) THEN
            PERFORM chat_federation_emit('kizuna.user.deleted', '', '', NEW.id, '', '{}', '已注销用户');
        END IF;
    ELSIF NEW.deleted_at IS NULL AND (NEW.display_name, NEW.username, NEW.bio) IS DISTINCT FROM (OLD.display_name, OLD.username, OLD.bio) AND EXISTS (
        SELECT 1 FROM chat_conversation_members m JOIN chat_federation_rooms r ON r.room_id = m.conversation_id
        WHERE m.user_id = NEW.id AND m.left_at IS NULL AND NOT r.read_only
    ) THEN
        data := jsonb_build_object('display_name', coalesce(nullif(NEW.display_name, ''), NEW.username), 'bio', coalesce(NEW.bio, ''));
        PERFORM chat_federation_emit('kizuna.user.profile', '', '', NEW.id, '', data, data->>'display_name');
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS chat_federation_profile_outbox ON users;
CREATE TRIGGER chat_federation_profile_outbox AFTER UPDATE OF username, display_name, bio, deleted_at ON users
    FOR EACH ROW EXECUTE FUNCTION chat_federation_local_profile();
