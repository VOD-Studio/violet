import type {
	ResumeDocument,
	ResumePrivacyMask,
	ResumeSection,
	ResumeSectionItem,
	ResumeSectionType,
	ResumeThemeConfig,
} from "./types";

/** 区块类型中文显示标签 */
export const RESUME_SECTION_TYPE_LABELS: Record<ResumeSectionType, string> = {
	experience: "工作经历",
	projects: "项目经历",
	education: "教育背景",
	skills: "专业技能",
	awards: "荣誉与证书",
	publications: "开源与文章",
	custom: "自定义区块",
};

/** 创建唯一本地条目 ID（供拖拽 key 与局部状态使用） */
export function createLocalResumeId(prefix: string): string {
	if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
		return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
	}
	return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 返回默认简历主题配置 */
export function createDefaultThemeConfig(): ResumeThemeConfig {
	return {
		accent_color: "#18181b",
		font_scale: "normal",
		paper_size: "A4",
		page_margin_mm: 14,
	};
}

/** 创建一个空的区块对象 */
export function createEmptySection(type: ResumeSectionType, title?: string): ResumeSection {
	return {
		id: createLocalResumeId("sec"),
		type,
		title: title ?? RESUME_SECTION_TYPE_LABELS[type],
		visible: true,
		items: [],
	};
}

/** 创建一个空的区块条目 */
export function createEmptySectionItem(): ResumeSectionItem {
	return {
		id: createLocalResumeId("item"),
		visible: true,
		title: "",
		subtitle: "",
		location: "",
		url: "",
		start_date: "",
		end_date: "",
		is_current: false,
		description_md: "",
		tags: [],
	};
}

/**
 * 解析 GitHub 仓库输入为 `owner/repo` 格式。
 *
 * 支持完整 URL（`https://github.com/owner/repo`、带 `.git` 或子路径）以及简写 `owner/repo`。
 *
 * @returns 规范化后的 `owner/repo`，格式无效返回 null
 */
export function parseGitHubRepoSlug(input: string): string | null {
	const trimmed = input.trim();
	if (!trimmed) {
		return null;
	}
	const shortMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/);
	if (shortMatch) {
		return `${shortMatch[1]}/${shortMatch[2]}`;
	}
	try {
		const normalized = trimmed.startsWith("http") ? trimmed : `https://${trimmed}`;
		const url = new URL(normalized);
		if (url.hostname !== "github.com" && url.hostname !== "www.github.com") {
			return null;
		}
		const parts = url.pathname
			.split("/")
			.map((s) => s.trim())
			.filter(Boolean);
		if (parts.length < 2) {
			return null;
		}
		const repo = parts[1].replace(/\.git$/i, "");
		if (!parts[0] || !repo) {
			return null;
		}
		return `${parts[0]}/${repo}`;
	} catch {
		return null;
	}
}

/**
 * 校验外部链接协议是否安全（仅允许 http / https / mailto）。
 */
export function isSafeResumeHref(href: string): boolean {
	const trimmed = href.trim();
	if (!trimmed) {
		return false;
	}
	try {
		const parsed = new URL(trimmed);
		return (
			parsed.protocol === "http:" ||
			parsed.protocol === "https:" ||
			parsed.protocol === "mailto:"
		);
	} catch {
		return false;
	}
}

/**
 * 按脱敏策略裁剪简历文档，用于编辑器内模拟公开展示视角。
 * 真实对外响应仍以服务端 `domain/resume/privacy.go` 为唯一权威。
 */
export function applyResumePrivacyMask(
	doc: ResumeDocument,
	mask: ResumePrivacyMask,
): ResumeDocument {
	const hiddenSet = new Set(mask.hidden_section_ids ?? []);
	const basics = doc.basics ?? {
		name: "",
		headline: "",
		email: "",
		phone: "",
		location: "",
		website: "",
		links: [],
		summary_md: "",
	};
	return {
		schema_version: doc.schema_version ?? 1,
		basics: {
			name: basics.name ?? "",
			headline: basics.headline ?? "",
			website: basics.website ?? "",
			summary_md: basics.summary_md ?? "",
			links: basics.links ?? [],
			email: mask.hide_email ? "" : (basics.email ?? ""),
			phone: mask.hide_phone ? "" : (basics.phone ?? ""),
			location: mask.hide_location ? "" : (basics.location ?? ""),
			avatar_media_id: mask.hide_avatar ? "" : (basics.avatar_media_id ?? ""),
			avatar_url: mask.hide_avatar ? "" : (basics.avatar_url ?? ""),
		},
		sections: (doc.sections ?? [])
			.filter((sec) => sec.visible && !hiddenSet.has(sec.id))
			.map((sec) => ({
				...sec,
				items: (sec.items ?? []).filter((item) => item.visible),
			}))
			.filter((sec) => sec.items.length > 0),
	};
}

/**
 * 格式化条目的起止日期展示文本。
 */
export function formatResumeDateRange(
	start?: string | null,
	end?: string | null,
	isCurrent?: boolean,
	locale = "zh-CN",
): string {
	const s = (start ?? "").trim();
	const e = (end ?? "").trim();
	const currentLabel = locale.toLowerCase().startsWith("en") ? "Present" : "至今";
	if (!s && !e && !isCurrent) {
		return "";
	}
	if (s && isCurrent) {
		return `${s} – ${currentLabel}`;
	}
	if (s && e) {
		return `${s} – ${e}`;
	}
	return s || e || currentLabel;
}

/**
 * 提取简历接口异常中的可读错误文案。
 */
export function resumeErrorMessage(err: unknown, fallback: string): string {
	if (err instanceof Error && err.message.trim()) {
		return err.message;
	}
	return fallback;
}
