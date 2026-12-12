-- 预置站点备案号设置项（默认留空，由各部署实例管理员在后台按需配置）
INSERT INTO site_settings (key, value) VALUES
    ('icp_number', ''),
    ('police_beian', '')
ON CONFLICT (key) DO NOTHING;
