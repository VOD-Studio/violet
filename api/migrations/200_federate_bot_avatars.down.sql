CREATE OR REPLACE FUNCTION chat_federation_local_profile() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    data JSONB;
    avatar_media_id TEXT;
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
    ELSIF NEW.deleted_at IS NULL
        AND (NEW.display_name, NEW.username, NEW.bio, NEW.avatar_url) IS DISTINCT FROM (OLD.display_name, OLD.username, OLD.bio, OLD.avatar_url)
        AND EXISTS (
            SELECT 1 FROM chat_conversation_members m JOIN chat_federation_rooms r ON r.room_id = m.conversation_id
            WHERE m.user_id = NEW.id AND m.left_at IS NULL AND NOT r.read_only
        ) THEN
        IF NEW.avatar_url ~* '^/(?:[^/?#]+/)*avatars?/[^?#]+$'
            AND NEW.avatar_url !~* '^/api/'
            AND position('..' in NEW.avatar_url) = 0
            AND position('//' in NEW.avatar_url) = 0 THEN
            avatar_media_id := 'avatar-' || NEW.id::text || '-' || left(md5(NEW.avatar_url), 8);
        END IF;
        data := jsonb_strip_nulls(jsonb_build_object(
            'display_name', coalesce(nullif(NEW.display_name, ''), NEW.username),
            'bio', coalesce(NEW.bio, ''),
            'avatar_media_id', avatar_media_id
        ));
        PERFORM chat_federation_emit('kizuna.user.profile', '', '', NEW.id, '', data, data->>'display_name');
    END IF;
    RETURN NEW;
END;
$$;
