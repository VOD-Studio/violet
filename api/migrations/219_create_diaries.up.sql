-- 莫芙日记（MofuBot 专属每日日记，与站长个人笔记及推文广场分离）。
CREATE TABLE diaries (
    id           UUID PRIMARY KEY,
    author_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    diary_date   VARCHAR(10) NOT NULL,
    title        VARCHAR(120) NOT NULL DEFAULT '',
    content_md   TEXT NOT NULL,
    content_html TEXT NOT NULL DEFAULT '',
    mood         VARCHAR(40) NOT NULL DEFAULT '',
    images       JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (diary_date ~ '^\d{4}-\d{2}-\d{2}$')
);

CREATE INDEX idx_diaries_date_created ON diaries (diary_date DESC, created_at DESC, id DESC);
CREATE INDEX idx_diaries_author_created ON diaries (author_id, created_at DESC, id DESC);
