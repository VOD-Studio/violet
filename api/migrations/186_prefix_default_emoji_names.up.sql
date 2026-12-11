-- 186: 为内置默认表情（Twemoji）统一添加 [默认_...] 前缀，消除与 B 站小黄脸等分组的同名 token 冲突；
-- 原短名保留在 meta.alias，供表情选择器搜索、短名展示与无冲突历史正文的兼容解析。
UPDATE emojis e
SET
    name = '[默认_' || trim(both '[]' from e.name) || ']',
    meta = jsonb_set(
        coalesce(e.meta, '{}'::jsonb),
        '{alias}',
        to_jsonb(trim(both '[]' from e.name)),
        true
    )
FROM emoji_groups g
WHERE e.group_id = g.id
  AND g.source = 'system'
  AND g.name = '默认表情'
  AND e.url LIKE '/emoji-defaults/%.svg'
  AND e.name LIKE '[%]'
  AND e.name NOT LIKE '[默认_%]';
