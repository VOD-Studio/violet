DROP INDEX IF EXISTS idx_notes_notebook_order;

ALTER TABLE notes
    DROP COLUMN IF EXISTS notebook_order,
    DROP COLUMN IF EXISTS notebook_id;

DROP TABLE IF EXISTS note_notebooks;

UPDATE notes SET note_type = 'unclassified' WHERE note_type IN ('quick', 'topic');

ALTER TABLE notes DROP CONSTRAINT IF EXISTS notes_note_type_check;
ALTER TABLE notes
    ADD CONSTRAINT notes_note_type_check
        CHECK (note_type IN ('unclassified', 'pitfall', 'idea', 'excerpt'));
