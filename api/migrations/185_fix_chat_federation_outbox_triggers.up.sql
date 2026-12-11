CREATE OR REPLACE FUNCTION chat_federation_plain_body(body TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
    SELECT btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(body,
        '!\[img:[^]]+\]', '[图片]', 'g'),
        '\[([^]:]+):[0-9a-fA-F-]{36}\]', ':\1:', 'g'),
        '@\(all:all\)', '@所有人', 'g'),
        '@\(([^:]+):[0-9a-fA-F-]{36}\)', '@\1', 'g'));
$$;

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
    sticker_data JSONB;
    caption TEXT;
    emoji_items JSONB;
    sending_bot BOOLEAN;
    create_mapping BOOLEAN := TG_OP = 'INSERT';
    mention TEXT[];
    display TEXT;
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
    -- Kizuna v0.1.0 has no structured mention syntax; emit human-readable @display_name
    -- instead of non-standard <@federation_id> tokens or synthetic remote_* shadow usernames.
    body := regexp_replace(body, '<@([A-Za-z0-9._-]+@[a-z0-9.-]+)>', '@\1', 'g');
    FOR mention IN SELECT regexp_matches(body, '(@\([^:]+:([0-9a-fA-F-]{36})\))', 'g') LOOP
        SELECT coalesce(nullif(u.display_name, ''), u.username) INTO display
        FROM users u WHERE u.id::text = lower(mention[2]);
        IF FOUND AND display <> '' THEN
            body := replace(body, mention[1], '@' || display);
        END IF;
    END LOOP;

    SELECT federation_id INTO reply FROM chat_federation_messages WHERE message_id = NEW.reply_to_id AND room_id = room.room_id;
    SELECT packed.caption, packed.fallback, packed.items, packed.sticker INTO caption, body, emoji_items, sticker_data
    FROM chat_federation_pack_emojis(NEW.id, body, media_origin, reply) packed;
    IF body = '' THEN body := CASE NEW.message_type WHEN 'image' THEN '[图片]' WHEN 'tweet_share' THEN '[推文]' WHEN 'music_share' THEN '[歌曲]' ELSE '[消息]' END; END IF;
    data := jsonb_strip_nulls(jsonb_build_object('body', body, 'reply_to', reply));

    IF NEW.deleted_at IS NULL THEN
        IF create_mapping OR mapping.event_type = 'kizuna.message.media' THEN
            SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                'media_id', CASE WHEN nullif(media_origin, '') IS NULL THEN f.id::text ELSE f.id::text || '@' || media_origin END,
                'mime_type', f.mime_type, 'size', f.size, 'width', f.width, 'height', f.height
            )) ORDER BY a.position) INTO items
            FROM chat_message_media a JOIN files f ON f.id = a.media_id
            WHERE a.message_id = NEW.id AND f.status = 'ready' AND f.deleted_at IS NULL
              AND f.size BETWEEN 1 AND 10485760
              AND f.mime_type IN ('image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif');
        END IF;
        IF items IS NOT NULL OR emoji_items IS NOT NULL THEN
            packed_type := 'kizuna.message.media';
            data := jsonb_strip_nulls(jsonb_build_object(
                'items', coalesce(items, '[]'::jsonb) || coalesce(emoji_items, '[]'::jsonb),
                'body', body,
                'caption', btrim(replace(caption, '[图片]', '')),
                'reply_to', reply
            ));
        END IF;
        IF NEW.message_type = 'text' AND sticker_data IS NOT NULL
           AND (create_mapping OR mapping.event_type = 'kizuna.ext.sticker') THEN
            packed_type := 'kizuna.ext.sticker';
            body := '[贴纸] ' || (sticker_data->>'alt');
            data := sticker_data;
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
        DELETE FROM chat_federation_emoji_media WHERE message_id = NEW.id;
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

CREATE OR REPLACE FUNCTION chat_federation_local_reaction() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    row_data chat_message_reactions%ROWTYPE;
    mapping RECORD;
    emoji TEXT;
    fallback TEXT;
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
    SELECT coalesce(nullif(text_content, ''), ':' || trim(both '[]' from name) || ':') INTO emoji FROM emojis WHERE id = row_data.emoji_id;
    IF FOUND AND emoji <> '' THEN
        fallback := CASE WHEN TG_OP = 'DELETE' THEN '取消回应 ' || emoji ELSE '回应 ' || emoji END;
        PERFORM chat_federation_emit('kizuna.ext.reaction.set', mapping.room_id::text, mapping.room_id_remote, row_data.user_id,
            gen_random_uuid()::text, jsonb_build_object('target', mapping.message_id, 'emoji', emoji,
            'action', CASE WHEN TG_OP = 'DELETE' THEN 'remove' ELSE 'add' END), fallback);
    END IF;
    RETURN NULL;
END;
$$;
