-- 212: 聊天成员治理（禁言原因、房间管理员、跨站禁言/角色发件箱）与跨站用户身份徽标。

ALTER TABLE users ADD COLUMN IF NOT EXISTS federation_badges JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE chat_conversation_members ADD COLUMN IF NOT EXISTS silenced_reason TEXT NOT NULL DEFAULT '';

DO $$
DECLARE
    con RECORD;
BEGIN
    FOR con IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'chat_conversation_members'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%role%'
    LOOP
        EXECUTE format('ALTER TABLE chat_conversation_members DROP CONSTRAINT %I', con.conname);
    END LOOP;
END;
$$;

ALTER TABLE chat_conversation_members
    ADD CONSTRAINT chat_conversation_members_role_check CHECK (role IN ('owner', 'admin', 'member'));

CREATE OR REPLACE FUNCTION chat_federation_local_member() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    room chat_federation_rooms%ROWTYPE;
    actor UUID;
    target TEXT;
    data JSONB;
    event TEXT;
BEGIN
    IF current_setting('violet.kizuna_apply', true) = 'yes' THEN RETURN NEW; END IF;
    actor := nullif(current_setting('violet.kizuna_actor', true), '')::uuid;
    IF actor IS NULL THEN RETURN NEW; END IF;
    SELECT * INTO room FROM chat_federation_rooms WHERE room_id = NEW.conversation_id;
    IF NOT FOUND THEN RETURN NEW; END IF;
    IF room.read_only THEN
        IF NEW.left_at IS NOT NULL AND actor = NEW.user_id THEN RETURN NEW; END IF;
        RAISE EXCEPTION 'federated room is archived' USING ERRCODE = '23514';
    END IF;
    SELECT coalesce(federation_id, id::text || '@' || room.owner_domain) INTO target FROM users
        WHERE id = NEW.user_id;
    IF NOT FOUND THEN RETURN NEW; END IF;
    IF NEW.left_at IS NULL AND (TG_OP = 'INSERT' OR OLD.left_at IS NOT NULL) THEN
        event := 'kizuna.member.join';
        data := jsonb_build_object('target_local_user_id', NEW.user_id::text, 'role', NEW.role);
    ELSIF TG_OP = 'UPDATE' AND OLD.left_at IS NULL AND NEW.left_at IS NOT NULL THEN
        IF actor = NEW.user_id THEN
            event := 'kizuna.member.leave';
            data := jsonb_build_object('target_local_user_id', NEW.user_id::text);
        ELSE
            event := 'kizuna.member.kick';
            data := jsonb_build_object('target', target);
        END IF;
    ELSIF TG_OP = 'UPDATE' AND NEW.left_at IS NULL AND room.role = 'owner' THEN
        IF (NEW.silenced, NEW.silenced_until, NEW.silenced_reason) IS DISTINCT FROM (OLD.silenced, OLD.silenced_until, OLD.silenced_reason) THEN
            event := 'kizuna.member.mute';
            data := jsonb_strip_nulls(jsonb_build_object(
                'target', target,
                'muted', NEW.silenced,
                'muted_until', CASE WHEN NEW.silenced AND NEW.silenced_until IS NOT NULL THEN to_char(NEW.silenced_until AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') ELSE NULL END,
                'reason', nullif(btrim(NEW.silenced_reason), '')
            ));
        ELSIF NEW.role IS DISTINCT FROM OLD.role THEN
            event := 'kizuna.member.role';
            data := jsonb_build_object('target', target, 'role', NEW.role);
        END IF;
    END IF;
    IF event IS NOT NULL THEN
        PERFORM chat_federation_emit(event, room.room_id::text, room.federation_id, actor, gen_random_uuid()::text, data, '');
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS chat_federation_member_outbox ON chat_conversation_members;
CREATE TRIGGER chat_federation_member_outbox AFTER INSERT OR UPDATE OF left_at, silenced, silenced_until, silenced_reason, role ON chat_conversation_members
    FOR EACH ROW EXECUTE FUNCTION chat_federation_local_member();

CREATE OR REPLACE FUNCTION chat_federation_user_badges(is_root BOOLEAN, role TEXT, email TEXT) RETURNS JSONB LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
    IF email LIKE '%@bot.violet.invalid' THEN
        RETURN '[]'::jsonb;
    END IF;
    IF is_root THEN
        RETURN '[{"label":"站长","tone":"accent"}]'::jsonb;
    END IF;
    IF role = 'superadmin' THEN
        RETURN '[{"label":"超管","tone":"accent"}]'::jsonb;
    END IF;
    IF role = 'admin' THEN
        RETURN '[{"label":"管理员","tone":"accent"}]'::jsonb;
    END IF;
    RETURN '[]'::jsonb;
END;
$$;

CREATE OR REPLACE FUNCTION chat_federation_local_profile() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    data JSONB;
    avatar_media_id TEXT;
    badges JSONB;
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
        AND (NEW.display_name, NEW.username, NEW.bio, NEW.avatar_url, NEW.role, NEW.is_root) IS DISTINCT FROM (OLD.display_name, OLD.username, OLD.bio, OLD.avatar_url, OLD.role, OLD.is_root)
        AND EXISTS (
            SELECT 1 FROM chat_conversation_members m JOIN chat_federation_rooms r ON r.room_id = m.conversation_id
            WHERE m.user_id = NEW.id AND m.left_at IS NULL AND NOT r.read_only
        ) THEN
        IF NEW.email LIKE '%@bot.violet.invalid' THEN
            IF EXISTS (SELECT 1 FROM files f WHERE f.url = NEW.avatar_url AND f.status = 'ready' AND f.deleted_at IS NULL AND f.mime_type LIKE 'image/%') THEN
                avatar_media_id := 'avatar-' || NEW.id::text || '-' || left(md5(NEW.avatar_url), 8);
            END IF;
        ELSIF NEW.avatar_url ~* '^/(?:[^/?#]+/)*avatars?/[^?#]+$'
            AND NEW.avatar_url !~* '^/api/'
            AND position('..' in NEW.avatar_url) = 0
            AND position('//' in NEW.avatar_url) = 0 THEN
            avatar_media_id := 'avatar-' || NEW.id::text || '-' || left(md5(NEW.avatar_url), 8);
        END IF;
        badges := chat_federation_user_badges(NEW.is_root, NEW.role, NEW.email);
        data := jsonb_strip_nulls(jsonb_build_object(
            'display_name', coalesce(nullif(NEW.display_name, ''), NEW.username),
            'bio', coalesce(NEW.bio, ''),
            'avatar_media_id', avatar_media_id,
            'badges', badges
        ));
        PERFORM chat_federation_emit('kizuna.user.profile', '', '', NEW.id, '', data, data->>'display_name');
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS chat_federation_profile_outbox ON users;
CREATE TRIGGER chat_federation_profile_outbox AFTER UPDATE OF username, display_name, bio, avatar_url, role, is_root, deleted_at ON users
    FOR EACH ROW EXECUTE FUNCTION chat_federation_local_profile();
