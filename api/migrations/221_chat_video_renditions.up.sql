-- 一条视频消息的各档清晰度，含随消息发出的那一份；media_id 为空表示发送者还没传完。
CREATE TABLE chat_message_videos (
    message_id UUID NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
    quality    VARCHAR(16) NOT NULL CHECK (quality IN ('original', '1080p', '720p', '480p')),
    media_id   UUID REFERENCES files(id) ON DELETE CASCADE,
    PRIMARY KEY (message_id, quality)
);

CREATE INDEX idx_chat_message_videos_media ON chat_message_videos (media_id);
