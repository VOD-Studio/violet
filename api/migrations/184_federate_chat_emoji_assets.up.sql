CREATE TABLE chat_federation_emoji_media (
    message_id UUID NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
    token TEXT NOT NULL,
    media_id TEXT NOT NULL UNIQUE,
    custom_emoji_id UUID REFERENCES custom_emojis(id) ON DELETE CASCADE,
    alt TEXT NOT NULL,
    path TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size BIGINT NOT NULL CHECK (size BETWEEN 1 AND 10485760),
    position INTEGER NOT NULL,
    PRIMARY KEY (message_id, token)
);

CREATE FUNCTION chat_federation_plain_body(body TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
    SELECT btrim(regexp_replace(regexp_replace(regexp_replace(body,
        '!\[img:[^]]+\]', '[图片]', 'g'), '\[([^]:]+):[0-9a-fA-F-]{36}\]', ':\1:', 'g'),
        '@\(([^:]+):[0-9a-fA-F-]{36}\)', '@\1', 'g'));
$$;

CREATE FUNCTION chat_federation_pack_emojis(message UUID, body TEXT, origin TEXT, reply TEXT)
RETURNS TABLE (caption TEXT, fallback TEXT, items JSONB, sticker JSONB) LANGUAGE plpgsql AS $$
DECLARE
    asset RECORD;
    builtin RECORD;
    wire_id TEXT;
    count_items INTEGER := 0;
BEGIN
    caption := body;
    fallback := body;
    IF strpos(body, '[') > 0 THEN
        -- Built-in Twemoji SVG names have a portable Unicode representation.
        FOR builtin IN
            SELECT e.name, e.text_content FROM emojis e JOIN emoji_groups g ON g.id = e.group_id AND g.is_enabled
            WHERE g.source = 'system' AND e.name LIKE '[%]' AND e.url LIKE '/emoji-defaults/%.svg'
              AND e.text_content <> '' AND strpos(body, e.name) > 0
              AND NOT EXISTS (SELECT 1 FROM chat_federation_emoji_media saved WHERE saved.message_id = message AND saved.token = e.name)
        LOOP
            caption := replace(caption, builtin.name, builtin.text_content);
            fallback := replace(fallback, builtin.name, builtin.text_content);
        END LOOP;
    END IF;
    FOR asset IN SELECT * FROM chat_federation_emoji_media WHERE message_id = message ORDER BY position LOOP
        wire_id := CASE WHEN nullif(origin, '') IS NULL THEN asset.media_id ELSE asset.media_id || '@' || origin END;
        caption := replace(caption, asset.token, ':violet.' || asset.media_id || ':');
        fallback := replace(fallback, asset.token, ':' || asset.alt || ':');
        items := coalesce(items, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
            'media_id', wire_id, 'mime_type', asset.mime_type, 'size', asset.size, 'alt', asset.alt
        ));
        count_items := count_items + 1;
        IF btrim(body) = asset.token AND asset.media_id LIKE 'sticker-%' THEN
            sticker := jsonb_strip_nulls(jsonb_build_object(
                'sticker_id', asset.media_id, 'media_id', wire_id, 'mime_type', asset.mime_type,
                'alt', asset.alt, 'reply_to', reply
            ));
        END IF;
    END LOOP;
    IF count_items <> 1 THEN sticker := NULL; END IF;
    caption := chat_federation_plain_body(caption);
    fallback := chat_federation_plain_body(fallback);
    RETURN NEXT;
END;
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
