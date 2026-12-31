-- 升级笔记形态分类（新增 quick 随记 / topic 主题笔记，保留旧类型兼容）并新增轻量笔记本。
ALTER TABLE notes DROP CONSTRAINT IF EXISTS notes_note_type_check;
ALTER TABLE notes
    ADD CONSTRAINT notes_note_type_check
        CHECK (note_type IN ('unclassified', 'quick', 'topic', 'pitfall', 'idea', 'excerpt'));

CREATE TABLE note_notebooks (
    id          UUID PRIMARY KEY,
    author_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title       VARCHAR(120) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    sort_order  INTEGER NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_note_notebooks_order ON note_notebooks (sort_order ASC, created_at ASC, id ASC);

ALTER TABLE notes
    ADD COLUMN notebook_id    UUID REFERENCES note_notebooks(id) ON DELETE SET NULL,
    ADD COLUMN notebook_order INTEGER NOT NULL DEFAULT 0;

CREATE INDEX idx_notes_notebook_order ON notes (notebook_id, notebook_order ASC, published_at ASC, id ASC)
    WHERE notebook_id IS NOT NULL;
