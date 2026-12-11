ALTER TABLE users ADD COLUMN federation_id TEXT UNIQUE,
    ADD COLUMN federation_anonymized_at TIMESTAMPTZ,
    ADD CONSTRAINT chat_shadow_no_credentials CHECK ((federation_id IS NULL AND email NOT LIKE '%@kizuna.violet.invalid') OR (
        NOT is_active AND NOT email_verified AND password_hash = '' AND google_id IS NULL AND github_id IS NULL AND NOT is_root
    ));

ALTER TABLE chat_messages DROP CONSTRAINT chk_chat_message_payload,
    ADD CONSTRAINT chk_chat_message_payload CHECK (
        deleted_at IS NOT NULL
        OR (message_type = 'text' AND (length(btrim(content)) > 0 OR bot_status IN ('pending', 'thinking', 'failed')))
        OR message_type = 'image'
        OR (message_type = 'system' AND length(btrim(content)) > 0)
        OR (message_type = 'tweet_share' AND shared_tweet_id IS NOT NULL)
        OR (message_type = 'music_share' AND music_share IS NOT NULL)
    );

ALTER TABLE chat_user_settings ADD COLUMN allow_federated_dm BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN share_federated_read_receipts BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN share_federated_presence BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE chat_conversation_members ADD COLUMN silenced_until TIMESTAMPTZ;

CREATE TABLE chat_federation_rooms (
    room_id UUID PRIMARY KEY REFERENCES chat_conversations(id) ON DELETE CASCADE,
    federation_id TEXT NOT NULL UNIQUE,
    owner_domain TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner', 'mirror')),
    read_only BOOLEAN NOT NULL DEFAULT FALSE,
    dm_txn TEXT UNIQUE
);

CREATE TABLE chat_federation_messages (
    message_id UUID PRIMARY KEY REFERENCES chat_messages(id) ON DELETE CASCADE,
    room_id UUID NOT NULL REFERENCES chat_federation_rooms(room_id) ON DELETE CASCADE,
    federation_id TEXT UNIQUE,
    seq BIGINT NOT NULL DEFAULT 0,
    mutation_seq BIGINT NOT NULL DEFAULT 0,
    event_type TEXT NOT NULL,
    content JSONB NOT NULL,
    fallback_text TEXT NOT NULL,
    reply_to TEXT NOT NULL DEFAULT '',
    txn_id TEXT,
    UNIQUE (room_id, txn_id)
);
CREATE INDEX chat_federation_messages_room_seq ON chat_federation_messages (room_id, seq DESC) WHERE seq > 0;

CREATE TABLE chat_federation_members (
    room_id UUID NOT NULL,
    user_id UUID NOT NULL,
    seq BIGINT NOT NULL,
    role TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (room_id, user_id),
    FOREIGN KEY (room_id, user_id) REFERENCES chat_conversation_members(conversation_id, user_id) ON DELETE CASCADE
);

CREATE TABLE chat_federation_receipts (
    room_id UUID NOT NULL REFERENCES chat_federation_rooms(room_id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    read_seq BIGINT NOT NULL,
    read_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (room_id, user_id)
);

CREATE TABLE chat_federation_applied (
    event_id TEXT PRIMARY KEY
);

CREATE TABLE chat_federation_reactions (
    message_id UUID NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL,
    active BOOLEAN NOT NULL,
    seq BIGINT NOT NULL,
    PRIMARY KEY (message_id, user_id, emoji)
);

CREATE TABLE chat_federation_invitations (
    id UUID NOT NULL UNIQUE,
    room_id UUID NOT NULL REFERENCES chat_federation_rooms(room_id) ON DELETE CASCADE,
    actor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    txn_id TEXT NOT NULL,
    target TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (room_id, actor_id, txn_id)
);

CREATE TABLE chat_federation_outbox (
    cursor BIGSERIAL PRIMARY KEY,
    event_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    event_type TEXT NOT NULL,
    local_room_id TEXT NOT NULL,
    federation_room_id TEXT NOT NULL,
    actor_local_user_id TEXT NOT NULL,
    txn_id TEXT NOT NULL,
    payload JSONB NOT NULL,
    fallback_text TEXT NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE FUNCTION chat_federation_emit(event TEXT, local_room TEXT, fed_room TEXT, actor UUID, txn TEXT, data JSONB, fallback TEXT)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    -- Commit order must match cursor order. A sequence alone can expose a later transaction first.
    PERFORM pg_advisory_xact_lock(704155907);
    INSERT INTO chat_federation_outbox (event_type, local_room_id, federation_room_id, actor_local_user_id, txn_id, payload, fallback_text)
    VALUES (event, local_room, fed_room, actor::text, txn, data, fallback);
END;
$$;

CREATE FUNCTION chat_federation_local_message() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    room chat_federation_rooms%ROWTYPE;
    mapping chat_federation_messages%ROWTYPE;
    body TEXT;
    reply TEXT;
    txn TEXT;
    data JSONB;
BEGIN
    IF current_setting('violet.kizuna_apply', true) = 'yes' OR NEW.message_type = 'system' THEN RETURN NEW; END IF;
    -- Match the lock used when enabling and archiving a room.
    PERFORM id FROM chat_conversations WHERE id = NEW.conversation_id FOR NO KEY UPDATE;
    SELECT * INTO room FROM chat_federation_rooms WHERE room_id = NEW.conversation_id;
    IF NOT FOUND THEN RETURN NEW; END IF;
    IF room.read_only THEN RAISE EXCEPTION 'federated room is archived' USING ERRCODE = '23514'; END IF;
    IF (TG_OP = 'INSERT' OR NEW.deleted_at IS NULL) AND NOT EXISTS (
        SELECT 1 FROM users WHERE id = NEW.sender_id AND is_active AND federation_id IS NULL
        AND email NOT LIKE '%@bot.violet.invalid' AND deleted_at IS NULL
    ) THEN RETURN NEW; END IF;

    -- Local-only identifiers in rich message syntax must not travel to peers.
    body := btrim(regexp_replace(regexp_replace(regexp_replace(NEW.content,
        '!\[img:[^]]+\]', '[图片]', 'g'), '\[([^]:]+):[0-9a-fA-F-]{36}\]', ':\1:', 'g'),
        '@\(([^:]+):[0-9a-fA-F-]{36}\)', '@\1', 'g'));
    IF body = '' THEN body := CASE NEW.message_type WHEN 'image' THEN '[图片]' WHEN 'tweet_share' THEN '[推文]' WHEN 'music_share' THEN '[歌曲]' ELSE '[消息]' END; END IF;
    SELECT federation_id INTO reply FROM chat_federation_messages WHERE message_id = NEW.reply_to_id AND room_id = room.room_id;
    data := jsonb_strip_nulls(jsonb_build_object('body', body, 'reply_to', reply));
    IF TG_OP = 'INSERT' THEN
        txn := NEW.id::text;
        INSERT INTO chat_federation_messages (message_id, room_id, event_type, content, fallback_text, reply_to, txn_id)
        VALUES (NEW.id, room.room_id, 'kizuna.message.text', data, body, coalesce(reply, ''), txn);
        PERFORM chat_federation_emit('kizuna.message.text', room.room_id::text, room.federation_id, NEW.sender_id, txn, data, body);
        RETURN NEW;
    END IF;
    SELECT * INTO mapping FROM chat_federation_messages WHERE message_id = NEW.id;
    IF NOT FOUND THEN RETURN NEW; END IF;
    IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at AND NEW.deleted_at IS NOT NULL THEN
        IF mapping.federation_id IS NULL THEN RAISE EXCEPTION 'federated message is awaiting confirmation' USING ERRCODE = '23514'; END IF;
        UPDATE chat_federation_messages SET content = '{}', fallback_text = '' WHERE message_id = NEW.id;
        UPDATE chat_messages SET content = '', shared_tweet_id = NULL, music_share = NULL WHERE id = NEW.id;
        DELETE FROM chat_message_media WHERE message_id = NEW.id;
        PERFORM chat_federation_emit('kizuna.message.redact', room.room_id::text, room.federation_id, coalesce(NEW.deleted_by, NEW.sender_id),
            gen_random_uuid()::text, jsonb_build_object('target', mapping.federation_id), '消息已删除');
    ELSIF OLD.deleted_at IS NULL AND NEW.content IS DISTINCT FROM OLD.content THEN
        IF mapping.federation_id IS NULL THEN RAISE EXCEPTION 'federated message is awaiting confirmation' USING ERRCODE = '23514'; END IF;
        UPDATE chat_federation_messages SET content = data, fallback_text = body WHERE message_id = NEW.id;
        PERFORM chat_federation_emit('kizuna.message.edit', room.room_id::text, room.federation_id, NEW.sender_id,
            gen_random_uuid()::text, jsonb_build_object('target', mapping.federation_id, 'content', data, 'fallback_text', body), body);
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER chat_federation_message_outbox AFTER INSERT OR UPDATE OF content, deleted_at ON chat_messages
    FOR EACH ROW EXECUTE FUNCTION chat_federation_local_message();

CREATE FUNCTION chat_federation_local_profile() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    data JSONB;
BEGIN
    IF NEW.federation_id IS NOT NULL OR NEW.email LIKE '%@bot.violet.invalid' THEN RETURN NEW; END IF;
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

CREATE TRIGGER chat_federation_profile_outbox AFTER UPDATE OF username, display_name, bio, deleted_at ON users
    FOR EACH ROW EXECUTE FUNCTION chat_federation_local_profile();

CREATE FUNCTION chat_federation_local_member() RETURNS trigger LANGUAGE plpgsql AS $$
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
        WHERE id = NEW.user_id AND email NOT LIKE '%@bot.violet.invalid';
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
    END IF;
    IF event IS NOT NULL THEN
        PERFORM chat_federation_emit(event, room.room_id::text, room.federation_id, actor, gen_random_uuid()::text, data, '');
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER chat_federation_member_outbox AFTER INSERT OR UPDATE OF left_at ON chat_conversation_members
    FOR EACH ROW EXECUTE FUNCTION chat_federation_local_member();

CREATE FUNCTION chat_federation_local_reaction() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    row_data chat_message_reactions%ROWTYPE;
    mapping RECORD;
    emoji TEXT;
BEGIN
    IF current_setting('violet.kizuna_apply', true) = 'yes' THEN RETURN NULL; END IF;
    row_data := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    SELECT f.federation_id AS message_id, r.room_id, r.federation_id AS room_id_remote, r.read_only INTO mapping
    FROM chat_federation_messages f JOIN chat_federation_rooms r ON r.room_id = f.room_id
    JOIN chat_messages m ON m.id = f.message_id WHERE f.message_id = row_data.message_id AND m.deleted_at IS NULL;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF mapping.read_only THEN RAISE EXCEPTION 'federated room is archived' USING ERRCODE = '23514'; END IF;
    IF mapping.message_id IS NULL OR NOT EXISTS (SELECT 1 FROM users WHERE id = row_data.user_id AND is_active AND federation_id IS NULL
        AND email NOT LIKE '%@bot.violet.invalid' AND deleted_at IS NULL) THEN RETURN NULL; END IF;
    SELECT coalesce(nullif(text_content, ''), ':' || name || ':') INTO emoji FROM emojis WHERE id = row_data.emoji_id;
    IF FOUND THEN
        PERFORM chat_federation_emit('kizuna.ext.reaction.set', mapping.room_id::text, mapping.room_id_remote, row_data.user_id,
            gen_random_uuid()::text, jsonb_build_object('target', mapping.message_id, 'emoji', emoji,
            'action', CASE WHEN TG_OP = 'DELETE' THEN 'remove' ELSE 'add' END), '');
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER chat_federation_reaction_outbox AFTER INSERT OR DELETE ON chat_message_reactions
    FOR EACH ROW EXECUTE FUNCTION chat_federation_local_reaction();

CREATE FUNCTION chat_federation_local_read() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    mapping RECORD;
BEGIN
    IF current_setting('violet.kizuna_apply', true) = 'yes' OR NOT EXISTS (
        SELECT 1 FROM users u LEFT JOIN chat_user_settings s ON s.user_id = u.id WHERE u.id = NEW.user_id
        AND u.federation_id IS NULL AND u.is_active AND u.deleted_at IS NULL AND u.email NOT LIKE '%@bot.violet.invalid'
        AND coalesce(s.share_federated_read_receipts, true)
    ) THEN RETURN NEW; END IF;
    SELECT f.federation_id AS message_id, f.seq, r.federation_id AS room_id INTO mapping
    FROM chat_federation_messages f JOIN chat_federation_rooms r ON r.room_id = f.room_id
    WHERE f.message_id = NEW.last_message_id AND f.room_id = NEW.conversation_id AND f.seq > 0 AND NOT r.read_only;
    IF FOUND THEN
        PERFORM chat_federation_emit('kizuna.read.advance', NEW.conversation_id::text, mapping.room_id, NEW.user_id,
            gen_random_uuid()::text, jsonb_build_object('last_read_seq', mapping.seq, 'last_read_federation_id', mapping.message_id), '');
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER chat_federation_read_outbox AFTER INSERT OR UPDATE OF last_message_id ON chat_read_positions
    FOR EACH ROW EXECUTE FUNCTION chat_federation_local_read();
