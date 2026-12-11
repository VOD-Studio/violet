-- 为聊天联邦支持双向用户头像同步：
-- 1. 本地用户变更 avatar_url 时触发 kizuna.user.profile 并下发 avatar_media_id；
-- 2. 为已加入活跃联邦房间的本地有头像用户补发一次 profile 事件，触发对端同步。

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

DROP TRIGGER IF EXISTS chat_federation_profile_outbox ON users;
CREATE TRIGGER chat_federation_profile_outbox AFTER UPDATE OF username, display_name, bio, avatar_url, deleted_at ON users
    FOR EACH ROW EXECUTE FUNCTION chat_federation_local_profile();

-- 通知对端拉取活跃联邦房间内本地用户已有的托管头像。
DO $$
DECLARE
    u RECORD;
    data JSONB;
BEGIN
    FOR u IN
        SELECT DISTINCT usr.id, usr.username, usr.display_name, usr.bio, usr.avatar_url
        FROM users usr
        JOIN chat_conversation_members m ON m.user_id = usr.id AND m.left_at IS NULL
        JOIN chat_federation_rooms r ON r.room_id = m.conversation_id AND NOT r.read_only
        WHERE usr.federation_id IS NULL
          AND usr.deleted_at IS NULL
          AND usr.is_active
          AND usr.avatar_url ~* '^/(?:[^/?#]+/)*avatars?/[^?#]+$'
          AND usr.avatar_url !~* '^/api/'
          AND position('..' in usr.avatar_url) = 0
          AND position('//' in usr.avatar_url) = 0
    LOOP
        data := jsonb_build_object(
            'display_name', coalesce(nullif(u.display_name, ''), u.username),
            'bio', coalesce(u.bio, ''),
            'avatar_media_id', 'avatar-' || u.id::text || '-' || left(md5(u.avatar_url), 8)
        );
        PERFORM chat_federation_emit('kizuna.user.profile', '', '', u.id, '', data, data->>'display_name');
    END LOOP;
END;
$$;
