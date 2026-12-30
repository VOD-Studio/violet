-- 本站计票的投票；跨站房间的投票仍由持有站点计票。
CREATE TABLE chat_polls (
    message_id   UUID PRIMARY KEY REFERENCES chat_messages(id) ON DELETE CASCADE,
    question     TEXT NOT NULL,
    options      JSONB NOT NULL,
    multi_select BOOLEAN NOT NULL DEFAULT FALSE,
    closed_at    TIMESTAMPTZ
);

CREATE TABLE chat_poll_votes (
    message_id UUID NOT NULL REFERENCES chat_polls(message_id) ON DELETE CASCADE,
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    option_ids JSONB NOT NULL,
    voted_at   TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (message_id, user_id)
);
