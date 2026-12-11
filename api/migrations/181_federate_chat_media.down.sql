DROP TRIGGER chat_federation_message_outbox ON chat_messages;
DROP TRIGGER chat_federation_message_insert_outbox ON chat_messages;

CREATE OR REPLACE FUNCTION chat_federation_local_message() RETURNS trigger LANGUAGE plpgsql AS $$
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
