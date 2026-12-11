CREATE OR REPLACE FUNCTION chat_federation_local_message() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    room chat_federation_rooms%ROWTYPE;
    mapping chat_federation_messages%ROWTYPE;
    body TEXT;
    reply TEXT;
    txn TEXT;
    data JSONB;
    items JSONB;
    packed_type TEXT := 'kizuna.message.text';
    media_origin TEXT;
    sticker TEXT[];
    sticker_data JSONB;
    sending_bot BOOLEAN;
    create_mapping BOOLEAN := TG_OP = 'INSERT';
    mention TEXT[];
    address TEXT;
BEGIN
    IF current_setting('violet.kizuna_apply', true) = 'yes' OR NEW.message_type = 'system' THEN RETURN NEW; END IF;
    -- Match the lock used when enabling and archiving a room.
    PERFORM id FROM chat_conversations WHERE id = NEW.conversation_id FOR NO KEY UPDATE;
    SELECT * INTO room FROM chat_federation_rooms WHERE room_id = NEW.conversation_id;
    IF NOT FOUND THEN RETURN NEW; END IF;
    IF room.read_only THEN RAISE EXCEPTION 'federated room is archived' USING ERRCODE = '23514'; END IF;
    SELECT u.email LIKE '%@bot.violet.invalid' INTO sending_bot
    FROM users u WHERE u.id = NEW.sender_id AND u.is_active AND u.federation_id IS NULL AND u.deleted_at IS NULL
      AND (u.email NOT LIKE '%@bot.violet.invalid' OR EXISTS (
          SELECT 1 FROM chat_bots b WHERE b.user_id = u.id AND b.enabled
      ));
    IF (TG_OP = 'INSERT' OR NEW.deleted_at IS NULL) AND NOT FOUND THEN RETURN NEW; END IF;
    IF NEW.bot_status IS NOT NULL AND NEW.bot_status <> 'completed' THEN RETURN NEW; END IF;

    IF TG_OP = 'UPDATE' THEN
        SELECT * INTO mapping FROM chat_federation_messages WHERE message_id = NEW.id;
        IF NOT FOUND THEN
            -- Streaming bot drafts stay local until the final update creates the federated message.
            IF NEW.bot_status IS DISTINCT FROM 'completed' OR OLD.bot_status = 'completed' THEN RETURN NEW; END IF;
            create_mapping := true;
        END IF;
        media_origin := split_part(mapping.federation_id, '@', 2);
    END IF;

    body := NEW.content;
    -- Bots never emit actionable mentions, preventing bot-to-bot wakeups between sites.
    body := regexp_replace(body, '<@([A-Za-z0-9._-]+@[a-z0-9.-]+)>', '@\1', 'g');
    IF NOT sending_bot THEN
        FOR mention IN SELECT regexp_matches(body, '(@\([^:]+:([0-9a-fA-F-]{36})\))', 'g') LOOP
            SELECT u.federation_id INTO address
            FROM chat_conversation_members m JOIN users u ON u.id = m.user_id
            WHERE m.conversation_id = NEW.conversation_id AND m.left_at IS NULL
              AND u.id::text = lower(mention[2]) AND u.federation_id IS NOT NULL;
            IF FOUND THEN
                body := replace(body, mention[1], '<@' || address || '>');
            END IF;
        END LOOP;
    END IF;
    -- Only validated federated addresses leave the site as actionable mentions.
    body := btrim(regexp_replace(regexp_replace(regexp_replace(body,
        '!\[img:[^]]+\]', '[图片]', 'g'), '\[([^]:]+):[0-9a-fA-F-]{36}\]', ':\1:', 'g'),
        '@\(([^:]+):[0-9a-fA-F-]{36}\)', '@\1', 'g'));
    IF body = '' THEN body := CASE NEW.message_type WHEN 'image' THEN '[图片]' WHEN 'tweet_share' THEN '[推文]' WHEN 'music_share' THEN '[歌曲]' ELSE '[消息]' END; END IF;
    SELECT federation_id INTO reply FROM chat_federation_messages WHERE message_id = NEW.reply_to_id AND room_id = room.room_id;
    data := jsonb_strip_nulls(jsonb_build_object('body', body, 'reply_to', reply));
    IF NEW.deleted_at IS NULL AND (create_mapping OR mapping.event_type = 'kizuna.message.media') THEN
        SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
            'media_id', CASE WHEN nullif(media_origin, '') IS NULL THEN f.id::text ELSE f.id::text || '@' || media_origin END,
            'mime_type', f.mime_type, 'size', f.size, 'width', f.width, 'height', f.height
        )) ORDER BY a.position) INTO items
        FROM chat_message_media a JOIN files f ON f.id = a.media_id
        WHERE a.message_id = NEW.id AND f.status = 'ready' AND f.deleted_at IS NULL
          AND f.size BETWEEN 1 AND 10485760
          AND f.mime_type IN ('image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif');
        IF items IS NOT NULL THEN
            packed_type := 'kizuna.message.media';
            data := jsonb_strip_nulls(jsonb_build_object(
                'items', items,
                'caption', btrim(replace(body, '[图片]', '')),
                'reply_to', reply
            ));
        END IF;
    END IF;
    IF NEW.deleted_at IS NULL AND NEW.message_type = 'text'
        AND (create_mapping OR mapping.event_type = 'kizuna.ext.sticker') THEN
        sticker := regexp_match(btrim(NEW.content), '^\[([^]:]+):([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\]$');
        IF sticker IS NOT NULL THEN
            SELECT jsonb_strip_nulls(jsonb_build_object(
                'sticker_id', e.id::text,
                'media_id', CASE WHEN nullif(media_origin, '') IS NULL THEN f.id::text ELSE f.id::text || '@' || media_origin END,
                'mime_type', f.mime_type, 'width', f.width, 'height', f.height, 'alt', e.name, 'reply_to', reply
            )) INTO sticker_data
            FROM custom_emojis e JOIN files f ON f.owner_id = e.owner_id AND f.url = e.url
            WHERE e.id = sticker[2]::uuid AND e.deleted_at IS NULL
              AND (e.owner_id = NEW.sender_id OR EXISTS (
                  SELECT 1 FROM custom_emoji_favorites fav WHERE fav.emoji_id = e.id AND fav.user_id = NEW.sender_id
              ))
              AND f.status = 'ready' AND f.deleted_at IS NULL
              AND f.size BETWEEN 1 AND 10485760
              AND f.mime_type IN ('image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif')
            ORDER BY f.id LIMIT 1;
            IF sticker_data IS NOT NULL THEN
                packed_type := 'kizuna.ext.sticker';
                body := '[贴纸] ' || (sticker_data->>'alt');
                data := sticker_data;
            END IF;
        END IF;
    END IF;
    IF create_mapping THEN
        txn := NEW.id::text;
        INSERT INTO chat_federation_messages (message_id, room_id, event_type, content, fallback_text, reply_to, txn_id)
        VALUES (NEW.id, room.room_id, packed_type, data, body, coalesce(reply, ''), txn);
        PERFORM chat_federation_emit(packed_type, room.room_id::text, room.federation_id, NEW.sender_id, txn, data, body);
        RETURN NEW;
    END IF;
    IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at AND NEW.deleted_at IS NOT NULL THEN
        IF mapping.federation_id IS NULL THEN RAISE EXCEPTION 'federated message is awaiting confirmation' USING ERRCODE = '23514'; END IF;
        UPDATE chat_federation_messages SET content = '{}', fallback_text = '' WHERE message_id = NEW.id;
        UPDATE chat_messages SET content = '', shared_tweet_id = NULL, music_share = NULL WHERE id = NEW.id;
        DELETE FROM chat_message_media WHERE message_id = NEW.id;
        PERFORM chat_federation_emit('kizuna.message.redact', room.room_id::text, room.federation_id, coalesce(NEW.deleted_by, NEW.sender_id),
            gen_random_uuid()::text, jsonb_build_object('target', mapping.federation_id), '消息已删除');
    ELSIF OLD.deleted_at IS NULL AND (NEW.content IS DISTINCT FROM OLD.content OR
        (mapping.event_type = 'kizuna.message.media' AND NEW.edited_at IS DISTINCT FROM OLD.edited_at)) THEN
        IF mapping.federation_id IS NULL THEN RAISE EXCEPTION 'federated message is awaiting confirmation' USING ERRCODE = '23514'; END IF;
        UPDATE chat_federation_messages SET content = data, fallback_text = body WHERE message_id = NEW.id;
        PERFORM chat_federation_emit('kizuna.message.edit', room.room_id::text, room.federation_id, NEW.sender_id,
            gen_random_uuid()::text, jsonb_build_object('target', mapping.federation_id, 'content', data, 'fallback_text', body), body);
    END IF;
    RETURN NEW;
END;
$$;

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
    END IF;
    IF event IS NOT NULL THEN
        PERFORM chat_federation_emit(event, room.room_id::text, room.federation_id, actor, gen_random_uuid()::text, data, '');
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER chat_federation_message_outbox ON chat_messages;
CREATE TRIGGER chat_federation_message_outbox AFTER UPDATE OF content, edited_at, deleted_at, bot_status ON chat_messages
    FOR EACH ROW EXECUTE FUNCTION chat_federation_local_message();
