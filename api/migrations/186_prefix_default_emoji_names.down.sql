UPDATE emojis e
SET
    name = '[' || substring(e.name FROM 5),
    meta = CASE
        WHEN e.meta IS NULL THEN NULL
        WHEN (e.meta - 'alias') = '{}'::jsonb THEN NULL
        ELSE e.meta - 'alias'
    END
FROM emoji_groups g
WHERE e.group_id = g.id
  AND g.source = 'system'
  AND g.name = '默认表情'
  AND e.url LIKE '/emoji-defaults/%.svg'
  AND e.name LIKE '[默认_%]';
