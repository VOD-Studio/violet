/**
 * 简历实体领域类型定义。
 *
 * 与后端 Go `domain/resume` 及 `application/resume` DTO 一一对应；
 * 后端可返回 null 的字段均诚实标注为 `T | null`。
 */

export type ResumeSectionType =
	| "experience"
	| "projects"
	| "education"
	| "skills"
	| "awards"
	| "publications"
	| "certifications"
	| "languages"
	| "research"
	| "portfolio"
	| "custom";

export type ResumeTemplateId =
	| "classic-mono"
	| "editorial-split"
	| "compact-ats"
	| "airy-grid"
	| "timeline"
	| "soft-band"
	| "serif-center";

export type ResumeFontScale = "compact" | "normal" | "relaxed";

export type ResumePaperSize = "A4" | "Letter";

export type ResumeBulletKind = "do" | "res" | "bg" | "hard" | "sol";

export type ResumeTypedLinkKind =
	| "repo"
	| "live"
	| "demo"
	| "doc"
	| "article"
	| "video"
	| "store"
	| "other";

export interface ResumeThemeConfig {
	/** 强调色 6 位十六进制值，如 #2f5d8a */
	accent_color: string;
	font_scale: ResumeFontScale;
	paper_size: ResumePaperSize;
	/** 页边距（毫米），范围 8–24 */
	page_margin_mm: number;
}

export interface ResumePrivacyMask {
	hide_phone: boolean;
	hide_wechat?: boolean;
	hide_email: boolean;
	hide_location: boolean;
	hide_avatar: boolean;
	hide_salary?: boolean;
	/** 默认 false，即个人信息不对外展示 */
	show_personal_info?: boolean;
	/** 为 true 时使用雇主对外代称替换真实公司名 */
	alias_org?: boolean;
	hidden_section_ids: string[];
	hidden_bullet_ids?: string[];
	watermark?: string;
}

export interface ResumeLink {
	id: string;
	label: string;
	url: string;
}

export interface ResumeKeyValueItem {
	id: string;
	label: string;
	value: string;
}

export interface ResumeJobIntent {
	role?: string;
	city?: string;
	/** 期望薪资，公开主简历默认隐藏 */
	salary?: string;
	availability?: string;
	work_type?: string;
}

export interface ResumeBullet {
	id: string;
	kind: ResumeBulletKind;
	text: string;
	/** 为 true 时在纸面和对外视图中省略 */
	hidden?: boolean;
}

export interface ResumeTypedLink {
	id: string;
	kind: ResumeTypedLinkKind;
	label: string;
	url?: string;
	/** 私有仓库仅展示标签，不输出 URL */
	is_private?: boolean;
}

export interface ResumeSubProject {
	id: string;
	title: string;
	subtitle?: string;
	start_date?: string;
	end_date?: string;
	is_current?: boolean;
	bullets?: ResumeBullet[];
	hidden?: boolean;
}

export interface ResumeExperienceRole {
	id: string;
	title: string;
	department?: string;
	employment_type?: string;
	location?: string;
	team_info?: string;
	start_date?: string;
	end_date?: string;
	is_current?: boolean;
	summary_md?: string;
	bullets?: ResumeBullet[];
	sub_projects?: ResumeSubProject[];
	tags?: string[];
	hidden?: boolean;
}

export interface ResumeBasics {
	name: string;
	english_name?: string;
	headline: string;
	avatar_media_id?: string;
	avatar_url?: string;
	email: string;
	phone: string;
	wechat?: string;
	location: string;
	website: string;
	links: ResumeLink[];
	personal_info?: ResumeKeyValueItem[];
	intent?: ResumeJobIntent | null;
	summary_md: string;
}

export interface ResumeSectionItem {
	id: string;
	visible: boolean;
	title: string;
	/** 对外代称（如「某头部支付公司」），启用 alias_org 时替换 title */
	public_alias?: string;
	/** 机构说明（如「金融科技 · 约 2,000 人」） */
	org_note?: string;
	subtitle: string;
	employment_type?: string;
	team_info?: string;
	/** 项目量化指标/亮点 */
	metrics?: string;
	location?: string;
	url?: string;
	start_date?: string;
	end_date?: string;
	is_current?: boolean;
	description_md: string;
	bullets?: ResumeBullet[];
	roles?: ResumeExperienceRole[];
	sub_projects?: ResumeSubProject[];
	links?: ResumeTypedLink[];
	tags: string[];
	/** 快照导入自站内项目时的来源项目 ID */
	source_project_id?: string;
	/** 快照导入自 GitHub 仓库时的 owner/repo */
	source_repo?: string;
	/** 最近一次同步来源快照的 RFC3339 时间戳 */
	source_synced_at?: string;
}

export interface ResumeSection {
	id: string;
	type: ResumeSectionType;
	title: string;
	visible: boolean;
	items: ResumeSectionItem[];
}

export interface ResumeDocument {
	schema_version: number;
	basics: ResumeBasics;
	sections: ResumeSection[];
}

export interface ResumeQuotaDTO {
	count: number;
	max_per_user: number;
}

export interface ResumeSummaryDTO {
	id: string;
	title: string;
	locale: string;
	template_id: ResumeTemplateId;
	theme_config: ResumeThemeConfig;
	draft_doc: ResumeDocument;
	is_published: boolean;
	is_primary_public: boolean;
	has_unpublished_changes: boolean;
	public_allow_pdf: boolean;
	active_share_count?: number;
	version: number;
	published_at: string | null;
	created_at: string;
	updated_at: string;
}

export interface ResumeDetailDTO {
	id: string;
	owner_id: string;
	title: string;
	locale: string;
	template_id: ResumeTemplateId;
	theme_config: ResumeThemeConfig;
	draft_doc: ResumeDocument;
	published_doc: ResumeDocument | null;
	published_presentation: Pick<
		ResumeSummaryDTO,
		"title" | "locale" | "template_id" | "theme_config"
	> | null;
	published_hash: string;
	is_published: boolean;
	is_primary_public: boolean;
	has_unpublished_changes: boolean;
	public_privacy_mask: ResumePrivacyMask;
	public_allow_pdf: boolean;
	version: number;
	published_at: string | null;
	created_at: string;
	updated_at: string;
}

export interface ResumePublicOwnerDTO {
	username: string;
	display_name: string;
	avatar_url: string;
}

export interface PublicResumeDTO {
	id: string;
	title: string;
	locale: string;
	template_id: ResumeTemplateId;
	theme_config: ResumeThemeConfig;
	document: ResumeDocument;
	allow_pdf: boolean;
	published_at: string;
	updated_at: string;
	owner: ResumePublicOwnerDTO;
}

export interface ResumeRevisionDTO {
	id: string;
	revision_no: number;
	note: string;
	title: string;
	locale: string;
	template_id: ResumeTemplateId;
	theme_config: ResumeThemeConfig;
	doc_snapshot: ResumeDocument;
	content_hash: string;
	created_at: string;
}

export interface ResumeExportJSONDTO {
	schema_version: number;
	exported_at?: string;
	title: string;
	locale: string;
	template_id: ResumeTemplateId;
	theme_config: ResumeThemeConfig;
	document: ResumeDocument;
}

export interface ResumeAdminSettingsDTO {
	default_username: string;
	max_per_user: number;
}

/** 独立内网 PDF 渲染服务的实时健康与容量快照 DTO */
export interface ResumeRendererHealthDTO {
	configured: boolean;
	healthy: boolean;
	browser_connected: boolean;
	/** 常驻 Chromium 版本号（如 Chrome/158.0...） */
	chromium_version?: string;
	active_jobs: number;
	queued_jobs: number;
	max_concurrent: number;
	/** 渲染服务允许排队的请求上限 */
	max_queue: number;
	total_rendered: number;
	/** 进程启动以来累计失败次数 */
	total_failed: number;
	/** 进程启动以来累计平滑重启 Chromium 次数 */
	browser_restarts: number;
	/** 渲染器与 Chromium 整棵进程树当前物理常驻内存（PSS，MB） */
	rss_mb: number;
	/** 触发平滑重启的物理内存阈值（MB） */
	max_browser_rss_mb: number;
	/** 触发平滑重启的单实例累计渲染任务阈值 */
	max_jobs_per_browser: number;
	/** 当前有效未过期的 PDF 磁盘缓存文件总数 */
	cache_file_count: number;
	/** 当前有效未过期的 PDF 磁盘缓存总字节占用 */
	cache_total_bytes: number;
	renderer_version: string;
	message?: string;
}

/** 服务端无头渲染器注入给 /internal/resume-print 的完整打印载荷 */
export interface ResumePrintPayload {
	document: ResumeDocument;
	template_id: ResumeTemplateId;
	theme_config: ResumeThemeConfig;
	locale: string;
	watermark?: string;
}

/** 后台公开主简历列表项（只暴露标题、状态与统计，不暴露正文） */
export interface ResumeAdminPublicDTO {
	id: string;
	title: string;
	locale: string;
	template_id: ResumeTemplateId;
	public_allow_pdf: boolean;
	/** 当前有效私密分享短链数 */
	active_share_count: number;
	/** 该简历名下私密短链累计浏览次数 */
	share_view_count: number;
	/** 该简历名下私密短链累计 PDF 下载次数 */
	share_download_count: number;
	published_at: string | null;
	updated_at: string;
	owner_id: string;
	owner: ResumePublicOwnerDTO;
}

/** 后台成员详情抽屉中的单份简历元数据（不含工作稿与发布正文） */
export interface ResumeAdminMemberResumeMetaDTO {
	id: string;
	title: string;
	template_id: ResumeTemplateId;
	is_published: boolean;
	is_primary_public: boolean;
	public_allow_pdf: boolean;
	published_at: string | null;
	updated_at: string;
}

/** 后台成员详情抽屉中的只读私密短链统计（不含完整短链令牌与访问码，后台不可单独吊销） */
export interface ResumeAdminMemberShareMetaDTO {
	id: string;
	resume_id: string;
	/** 脱敏后的短链前缀预览（如 `aB3d••••`），不可拼出可访问路径 */
	token_preview: string;
	label: string;
	has_passcode: boolean;
	allow_pdf: boolean;
	is_active: boolean;
	expires_at: string | null;
	revoked_at: string | null;
	view_count: number;
	download_count: number;
	last_accessed_at: string | null;
}

/** 后台成员简历治理详情抽屉 DTO（严格遵守只看标题、状态与统计原则） */
export interface ResumeAdminMemberDetailDTO {
	owner: ResumePublicOwnerDTO;
	owner_id: string;
	/** 当前站点单用户简历配额上限 */
	max_per_user: number;
	resumes: ResumeAdminMemberResumeMetaDTO[];
	share_links: ResumeAdminMemberShareMetaDTO[];
	active_share_count: number;
}

export interface CreateResumePayload {
	title?: string;
	locale?: string;
	template_id?: ResumeTemplateId;
	theme_config?: ResumeThemeConfig;
	draft_doc?: ResumeDocument;
}

export interface SaveResumePayload {
	expected_version: number;
	title: string;
	locale: string;
	template_id: ResumeTemplateId;
	theme_config: ResumeThemeConfig;
	draft_doc: ResumeDocument;
}

export interface PublishResumePayload {
	expected_version: number;
	note?: string;
}

export interface SetPrimaryResumePayload {
	expected_version: number;
	enabled: boolean;
	public_privacy_mask?: ResumePrivacyMask;
	public_allow_pdf?: boolean;
}

/** 私密分享短链配置与访问统计 DTO（不含密码哈希） */
export interface ResumeShareLinkDTO {
	id: string;
	resume_id: string;
	/** 高熵 URL 短链令牌，对应公开访问路径 `/r/{token}` */
	token: string;
	/** 投递备注标签；未填时为空串 */
	label: string;
	/** 是否启用了访问码（前端不感知明文或哈希） */
	has_passcode: boolean;
	/** 该短链独立生效的服务端脱敏规则与页脚水印 */
	privacy_mask: ResumePrivacyMask;
	allow_pdf: boolean;
	/** 过期时间（RFC3339）；`null` 表示永不过期 */
	expires_at: string | null;
	/** 手动吊销时间（RFC3339）；非 `null` 表示已立即失效 */
	revoked_at: string | null;
	/** 当前时刻是否有效（未吊销且未过期） */
	is_active: boolean;
	view_count: number;
	download_count: number;
	/** 最近一次成功浏览或导出 PDF 的时间；从未访问为 `null` */
	last_accessed_at: string | null;
	created_at: string;
	updated_at: string;
}

export interface CreateResumeSharePayload {
	label?: string;
	/** 可选访问码（4–64 字符）；省略或空串表示无需访问码 */
	passcode?: string;
	/** 省略时由服务端填充默认公开脱敏策略 */
	privacy_mask?: ResumePrivacyMask;
	/** @default true */
	allow_pdf?: boolean;
	/** 显式过期时间（RFC3339），优先级高于 `expires_in_days`；均为空表示永不过期 */
	expires_at?: string | null;
	/** 便捷有效天数（1–3650） */
	expires_in_days?: number | null;
}

/** 更新私密短链入参（PATCH 语义：未传字段保持原值） */
export interface UpdateResumeSharePayload {
	label?: string;
	/** 重设新访问码（4–64 字符）；重设后旧访客 Cookie 立即失效 */
	passcode?: string;
	/** 为 `true` 时移除访问码限制，优先于 `passcode` */
	clear_passcode?: boolean;
	privacy_mask?: ResumePrivacyMask;
	allow_pdf?: boolean;
	/** 显式过期时间（RFC3339），优先于 `expires_in_days` */
	expires_at?: string | null;
	expires_in_days?: number | null;
	/** 为 `true` 时改为永不过期，优先于 `expires_at` / `expires_in_days` */
	clear_expiry?: boolean;
}

/** 访客访问 `/api/v1/resumes/shared/{token}` 的响应 DTO */
export interface SharedResumeResponseDTO {
	/** 为 `true` 时未通过访问码校验，`resume` 恒为 `null` 且 `allow_pdf` 恒为 `false` */
	requires_passcode: boolean;
	/** 分享备注；即使处于访问码锁定态也返回，供访客确认来源 */
	label: string;
	allow_pdf: boolean;
	/** 该短链配置的页脚水印；锁定态为空 */
	watermark?: string;
	expires_at: string | null;
	/** 服务端已按该短链 `privacy_mask` 裁剪后的发布版简历；锁定态恒为 `null` */
	resume: PublicResumeDTO | null;
}
