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
	| "custom";

export type ResumeTemplateId = "classic-mono" | "editorial-split" | "compact-ats";

export type ResumeFontScale = "compact" | "normal" | "relaxed";

export type ResumePaperSize = "A4" | "Letter";

export interface ResumeThemeConfig {
	/** 强调色 6 位十六进制值，如 #18181b */
	accent_color: string;
	font_scale: ResumeFontScale;
	paper_size: ResumePaperSize;
	/** 页边距（毫米），范围 8–24 */
	page_margin_mm: number;
}

export interface ResumePrivacyMask {
	hide_phone: boolean;
	hide_email: boolean;
	hide_location: boolean;
	hide_avatar: boolean;
	hidden_section_ids: string[];
}

export interface ResumeLink {
	id: string;
	label: string;
	url: string;
}

export interface ResumeBasics {
	name: string;
	headline: string;
	avatar_media_id?: string;
	avatar_url?: string;
	email: string;
	phone: string;
	location: string;
	website: string;
	links: ResumeLink[];
	summary_md: string;
}

export interface ResumeSectionItem {
	id: string;
	visible: boolean;
	title: string;
	subtitle: string;
	location?: string;
	url?: string;
	start_date?: string;
	end_date?: string;
	is_current?: boolean;
	description_md: string;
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

export interface ResumeSummaryDTO {
	id: string;
	title: string;
	locale: string;
	template_id: ResumeTemplateId;
	is_published: boolean;
	is_primary_public: boolean;
	has_unpublished_changes: boolean;
	public_allow_pdf: boolean;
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

export interface ResumeAdminPublicDTO {
	id: string;
	title: string;
	locale: string;
	template_id: ResumeTemplateId;
	public_allow_pdf: boolean;
	published_at: string | null;
	updated_at: string;
	owner_id: string;
	owner: ResumePublicOwnerDTO;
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
