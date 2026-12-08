CREATE TABLE IF NOT EXISTS moderation_scene_policies (
	scene TEXT PRIMARY KEY CHECK (scene IN ('comment', 'friendlink', 'chat', 'tweet', 'profile', 'custom_emoji')),
	enabled BOOLEAN NOT NULL DEFAULT TRUE,
	exempt_admin BOOLEAN NOT NULL DEFAULT TRUE,
	prohibited_action TEXT NOT NULL,
	sensitive_action TEXT NOT NULL,
	mild_action TEXT NOT NULL,
	ad_action TEXT NOT NULL,
	blacklist_action TEXT NOT NULL,
	max_links INT NOT NULL DEFAULT 2,
	trust_approved_threshold INT NOT NULL DEFAULT 0,
	llm_enabled BOOLEAN NOT NULL DEFAULT FALSE,
	llm_fallback_action TEXT NOT NULL DEFAULT 'review',
	updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO moderation_scene_policies (
	scene, enabled, exempt_admin,
	prohibited_action, sensitive_action, mild_action, ad_action, blacklist_action,
	max_links, trust_approved_threshold, llm_enabled, llm_fallback_action
) VALUES
	('comment', TRUE, TRUE, 'block', 'review', 'mask', 'spam', 'spam', 2, 0, FALSE, 'review'),
	('friendlink', TRUE, TRUE, 'block', 'review', 'review', 'block', 'block', 3, 0, FALSE, 'review'),
	('chat', TRUE, TRUE, 'block', 'block', 'mask', 'block', 'block', 3, 0, FALSE, 'allow'),
	('tweet', TRUE, TRUE, 'block', 'block', 'mask', 'block', 'block', 4, 0, FALSE, 'allow'),
	('profile', TRUE, TRUE, 'block', 'block', 'block', 'block', 'block', 1, 0, FALSE, 'allow'),
	('custom_emoji', TRUE, TRUE, 'block', 'block', 'block', 'block', 'block', 0, 0, FALSE, 'allow')
ON CONFLICT (scene) DO NOTHING;

CREATE TABLE IF NOT EXISTS moderation_terms (
	id UUID PRIMARY KEY,
	kind TEXT NOT NULL CHECK (kind IN ('word', 'whitelist', 'regex')),
	pattern TEXT NOT NULL CHECK (char_length(pattern) BETWEEN 1 AND 256),
	category TEXT NOT NULL DEFAULT 'custom' CHECK (category IN ('prohibited', 'ad', 'abuse', 'custom')),
	severity TEXT NOT NULL DEFAULT 'review' CHECK (severity IN ('block', 'review', 'mask', 'none')),
	enabled BOOLEAN NOT NULL DEFAULT TRUE,
	source TEXT NOT NULL DEFAULT 'custom' CHECK (source IN ('builtin', 'custom')),
	note TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_moderation_terms_kind_pattern ON moderation_terms (kind, lower(pattern));
CREATE INDEX IF NOT EXISTS idx_moderation_terms_enabled ON moderation_terms (enabled);

CREATE TABLE IF NOT EXISTS moderation_blacklist (
	id UUID PRIMARY KEY,
	kind TEXT NOT NULL CHECK (kind IN ('ip_hash', 'email', 'email_domain', 'link_domain')),
	value TEXT NOT NULL CHECK (char_length(value) BETWEEN 1 AND 256),
	reason TEXT NOT NULL DEFAULT '',
	enabled BOOLEAN NOT NULL DEFAULT TRUE,
	created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_moderation_blacklist_kind_value ON moderation_blacklist (kind, lower(value));
CREATE INDEX IF NOT EXISTS idx_moderation_blacklist_enabled ON moderation_blacklist (enabled);

ALTER TABLE comments ADD COLUMN IF NOT EXISTS moderation_hits JSONB NOT NULL DEFAULT '[]'::jsonb;

INSERT INTO moderation_terms (id, kind, pattern, category, severity, enabled, source, note) VALUES
	('0195f000-0000-7000-8000-000000000001', 'word', '办证刻章', 'ad', 'review', TRUE, 'builtin', '常见灰产广告词'),
	('0195f000-0000-7000-8000-000000000002', 'word', '代开发票', 'ad', 'review', TRUE, 'builtin', '常见灰产广告词'),
	('0195f000-0000-7000-8000-000000000003', 'word', '博彩娱乐城', 'prohibited', 'block', TRUE, 'builtin', '赌博推广'),
	('0195f000-0000-7000-8000-000000000004', 'word', '澳门新葡京', 'prohibited', 'block', TRUE, 'builtin', '赌博推广'),
	('0195f000-0000-7000-8000-000000000005', 'word', '刷单兼职', 'ad', 'review', TRUE, 'builtin', '兼职刷单引流'),
	('0195f000-0000-7000-8000-000000000006', 'word', '日赚千元', 'ad', 'review', TRUE, 'builtin', '引流广告话术'),
	('0195f000-0000-7000-8000-000000000007', 'word', '包过代考', 'prohibited', 'block', TRUE, 'builtin', '作弊推广'),
	('0195f000-0000-7000-8000-000000000008', 'word', '傻逼', 'abuse', 'mask', TRUE, 'builtin', '基础辱骂词（可打码）'),
	('0195f000-0000-7000-8000-000000000009', 'word', '操你妈', 'abuse', 'block', TRUE, 'builtin', '严重人身攻击'),
	('0195f000-0000-7000-8000-000000000010', 'word', '妈卖批', 'abuse', 'mask', TRUE, 'builtin', '基础辱骂词（可打码）'),
	('0195f000-0000-7000-8000-000000000011', 'regex', '(?i)(?:加|联系|详询|咨询)[^\p{Han}a-z0-9]{0,3}(?:微信|vx|v信|威信|qq|扣扣|tg|telegram)[^\p{Han}a-z0-9]{0,3}[a-z0-9_-]{5,}', 'ad', 'review', TRUE, 'builtin', '引流联系方式推广'),
	('0195f000-0000-7000-8000-000000000012', 'regex', '(?i)t\.me/[a-z0-9_]{4,}', 'ad', 'review', TRUE, 'builtin', 'Telegram 群组引流链接')
ON CONFLICT (kind, lower(pattern)) DO NOTHING;

INSERT INTO permissions (code, name, type, parent_id, sort, is_builtin)
VALUES ('moderation', '内容风控', 'menu', NULL, 22, TRUE) ON CONFLICT (code) DO NOTHING;

INSERT INTO permissions (code, name, description, type, is_builtin) VALUES
	('moderation:view', '查看内容风控', '查看场景审核策略、敏感词库、黑名单与在线试测', 'action', TRUE),
	('moderation:manage', '管理内容风控', '编辑场景策略、维护词库正则与黑名单、批量导入导出', 'action', TRUE)
ON CONFLICT (code) DO NOTHING;

UPDATE permissions p SET parent_id = m.id FROM permissions m
WHERE m.code = 'moderation' AND m.type = 'menu' AND p.code IN ('moderation:view', 'moderation:manage');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'admin' AND p.code IN ('moderation:view', 'moderation:manage') ON CONFLICT DO NOTHING;
