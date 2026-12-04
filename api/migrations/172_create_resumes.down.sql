DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('resume:self', 'resume:view', 'resume:manage'));

DELETE FROM permissions WHERE code IN ('resume:self', 'resume:view', 'resume:manage');

DELETE FROM role_permissions
WHERE permission_id IN (
    SELECT id FROM permissions
    WHERE code = 'resume' AND type = 'menu'
      AND NOT EXISTS (SELECT 1 FROM permissions child WHERE child.parent_id = permissions.id)
);

DELETE FROM permissions p
WHERE code = 'resume' AND type = 'menu'
  AND NOT EXISTS (SELECT 1 FROM permissions child WHERE child.parent_id = p.id);

DROP TABLE IF EXISTS resume_revisions;
DROP TABLE IF EXISTS resumes;
