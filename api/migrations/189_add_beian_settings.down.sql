-- 回滚站点备案号设置项
DELETE FROM site_settings
WHERE key IN ('icp_number', 'police_beian');
