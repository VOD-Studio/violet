import type {
	ResumeBullet,
	ResumeBulletKind,
	ResumeDocument,
	ResumeExperienceRole,
	ResumeKeyValueItem,
	ResumePrivacyMask,
	ResumeSection,
	ResumeSectionItem,
	ResumeSectionType,
	ResumeSubProject,
	ResumeTemplateId,
	ResumeThemeConfig,
	ResumeTypedLink,
	ResumeTypedLinkKind,
} from "./types";

/** 区块类型中文显示标签 */
export const RESUME_SECTION_TYPE_LABELS: Record<ResumeSectionType, string> = {
	experience: "工作经历",
	projects: "项目",
	education: "教育",
	skills: "技能",
	languages: "语言",
	certifications: "证书",
	awards: "荣誉与演讲",
	publications: "发表与开源",
	research: "科研经历",
	portfolio: "作品集",
	custom: "自定义区块",
};

/** 要点语义类型中文标签 */
export const RESUME_BULLET_KIND_LABELS: Record<ResumeBulletKind, string> = {
	do: "做法",
	res: "结果",
	bg: "背景",
	hard: "难点",
	sol: "方案",
};

/** 带类型链接分类标签 */
export const RESUME_LINK_KIND_LABELS: Record<ResumeTypedLinkKind, string> = {
	repo: "仓库",
	live: "线上",
	demo: "演示",
	doc: "文档",
	article: "文章",
	video: "视频",
	store: "商店",
	other: "链接",
};

/** 强调色预设色板 */
export const DEFAULT_RESUME_ACCENT_COLOR = "#2f5d8a";

export const RESUME_ACCENT_SWATCHES = [
	{ color: DEFAULT_RESUME_ACCENT_COLOR, label: "墨蓝" },
	{ color: "#8a3b4a", label: "酒红" },
	{ color: "#3f6b4f", label: "松绿" },
	{ color: "#9a5b2e", label: "赭石" },
	{ color: "#1c1b20", label: "墨黑" },
] as const;

export interface ResumeTemplateMeta {
	id: ResumeTemplateId;
	name: string;
	shortTag: string;
	description: string;
	tags: string[];
}

/** 七套 A4 模板规格目录（与 UED 七套模板画板一致） */
export const RESUME_TEMPLATES: ResumeTemplateMeta[] = [
	{
		id: "airy-grid",
		name: "留白",
		shortTag: "时间左置",
		description: "时间独占左栏，细体大字，大量留白。",
		tags: ["单栏", "无头像", "时间左置"],
	},
	{
		id: "timeline",
		name: "时间线",
		shortTag: "层级清楚",
		description: "一条细线串起区块、公司和职位，圆点分出层级。",
		tags: ["单栏", "头像在左", "层级清楚"],
	},
	{
		id: "soft-band",
		name: "色带",
		shortTag: "轻彩色",
		description: "头部一条浅色带，区块标题是胶囊，联系方式做成小标签。",
		tags: ["单栏", "头像在右", "轻彩色"],
	},
	{
		id: "serif-center",
		name: "素笺",
		shortTag: "居中衬线",
		description: "居中衬线，双线分隔，标题两侧细线，像一页书。",
		tags: ["单栏", "居中", "衬线"],
	},
	{
		id: "classic-mono",
		name: "经典",
		shortTag: "悬挂标题",
		description: "单栏，栏目名悬挂在左侧，日期右对齐。",
		tags: ["单栏", "头像在右", "悬挂标题"],
	},
	{
		id: "editorial-split",
		name: "双栏",
		shortTag: "侧栏分页",
		description: "左栏放联系方式、意向、技能与教育，右栏只讲经历。",
		tags: ["双栏", "头像在左栏", "侧栏分页"],
	},
	{
		id: "compact-ats",
		name: "紧凑 ATS",
		shortTag: "纯文字",
		description: "纯文字线性排版，没有颜色和栏位，招聘系统解析最稳。",
		tags: ["单栏", "无图形", "最省版面"],
	},
];

export const RESUME_TEMPLATE_MAP: Record<ResumeTemplateId, ResumeTemplateMeta> = Object.fromEntries(
	RESUME_TEMPLATES.map((t) => [t.id, t]),
) as Record<ResumeTemplateId, ResumeTemplateMeta>;

/** 返回模板显示名称（遇到未知标识平稳回退到「经典」） */
export function getResumeTemplateName(id?: string | null): string {
	if (!id) return RESUME_TEMPLATE_MAP["classic-mono"].name;
	return RESUME_TEMPLATE_MAP[id as ResumeTemplateId]?.name ?? id;
}

/**
 * 为纸面分页、选中和编辑定位生成同一条路径。文档 ID 只在父节点内唯一。
 * @param sectionId 区块 ID
 * @param children 依次为条目、职位和子项目的原始 ID
 */
export function resumeBlockKey(sectionId: string, ...children: string[]): string {
	return JSON.stringify([sectionId, ...children]);
}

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
		accent_color: "#2f5d8a",
		font_scale: "normal",
		paper_size: "A4",
		page_margin_mm: 14,
	};
}

/** 返回默认公开脱敏配置 */
export function createDefaultPrivacyMask(): ResumePrivacyMask {
	return {
		hide_phone: true,
		hide_wechat: true,
		hide_email: false,
		hide_location: false,
		hide_avatar: false,
		hide_salary: true,
		show_personal_info: false,
		alias_org: false,
		hidden_section_ids: [],
		hidden_bullet_ids: [],
		watermark: "",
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

/** 创建一条结构化要点 */
export function createEmptyBullet(kind: ResumeBulletKind = "do", text = ""): ResumeBullet {
	return {
		id: createLocalResumeId("b"),
		kind,
		text,
		hidden: false,
	};
}

/** 创建一条子项目 */
export function createEmptySubProject(): ResumeSubProject {
	return {
		id: createLocalResumeId("sub"),
		title: "",
		subtitle: "",
		start_date: "",
		end_date: "",
		is_current: false,
		bullets: [createEmptyBullet("do")],
	};
}

/** 创建一条公司下职位 */
export function createEmptyRole(): ResumeExperienceRole {
	return {
		id: createLocalResumeId("role"),
		title: "",
		department: "",
		employment_type: "全职",
		location: "",
		team_info: "",
		start_date: "",
		end_date: "",
		is_current: false,
		summary_md: "",
		bullets: [createEmptyBullet("do")],
		sub_projects: [],
		tags: [],
	};
}

/** 创建一条带类型链接 */
export function createEmptyTypedLink(kind: ResumeTypedLinkKind = "repo"): ResumeTypedLink {
	return {
		id: createLocalResumeId("lk"),
		kind,
		label: RESUME_LINK_KIND_LABELS[kind],
		url: "",
		is_private: false,
	};
}

/** 创建一条个人信息键值项 */
export function createEmptyPersonalInfoItem(label = "", value = ""): ResumeKeyValueItem {
	return {
		id: createLocalResumeId("pi"),
		label,
		value,
	};
}

/** 创建一个空的区块条目 */
export function createEmptySectionItem(type?: ResumeSectionType): ResumeSectionItem {
	if (type === "experience") {
		return {
			id: createLocalResumeId("item"),
			visible: true,
			title: "",
			public_alias: "",
			org_note: "",
			subtitle: "",
			description_md: "",
			roles: [createEmptyRole()],
			tags: [],
		};
	}
	if (type === "projects") {
		return {
			id: createLocalResumeId("item"),
			visible: true,
			title: "",
			subtitle: "个人项目",
			metrics: "",
			start_date: "",
			end_date: "",
			is_current: false,
			description_md: "",
			bullets: [createEmptyBullet("do")],
			links: [],
			tags: [],
		};
	}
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

function filterVisibleBullets(
	bullets: ResumeBullet[] | undefined,
	hiddenSet: Set<string>,
): ResumeBullet[] {
	if (!bullets?.length) return [];
	const out: ResumeBullet[] = [];
	let skipPairedSol = false;
	for (const b of bullets) {
		if (b.kind === "sol" && skipPairedSol) {
			skipPairedSol = false;
			continue;
		}
		if (b.hidden || hiddenSet.has(b.id)) {
			skipPairedSol = b.kind === "hard";
			continue;
		}
		skipPairedSol = false;
		out.push(b);
	}
	return out;
}

function filterVisibleSubProjects(
	subs: ResumeSubProject[] | undefined,
	hiddenSet: Set<string>,
): ResumeSubProject[] {
	if (!subs?.length) return [];
	return subs
		.filter((sp) => !sp.hidden)
		.map((sp) => ({
			...sp,
			bullets: filterVisibleBullets(sp.bullets, hiddenSet),
		}));
}

/**
 * 按脱敏策略裁剪简历文档，用于编辑器分享视角预览。
 * 真实对外响应仍以服务端 `domain/resume/privacy.go` 为唯一权威。
 */
export function applyResumePrivacyMask(
	doc: ResumeDocument,
	mask: ResumePrivacyMask,
): ResumeDocument {
	const hiddenSections = new Set(mask.hidden_section_ids ?? []);
	const hiddenBullets = new Set(mask.hidden_bullet_ids ?? []);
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

	const intent = basics.intent
		? {
				...basics.intent,
				salary: mask.hide_salary ? "" : (basics.intent.salary ?? ""),
			}
		: null;
	const hasIntent =
		intent &&
		Boolean(
			intent.role?.trim() ||
				intent.city?.trim() ||
				intent.salary?.trim() ||
				intent.availability?.trim() ||
				intent.work_type?.trim(),
		);

	return {
		schema_version: doc.schema_version ?? 1,
		basics: {
			name: basics.name ?? "",
			english_name: basics.english_name ?? "",
			headline: basics.headline ?? "",
			website: basics.website ?? "",
			summary_md: basics.summary_md ?? "",
			links: basics.links ?? [],
			email: mask.hide_email ? "" : (basics.email ?? ""),
			phone: mask.hide_phone ? "" : (basics.phone ?? ""),
			wechat: mask.hide_wechat ? "" : (basics.wechat ?? ""),
			location: mask.hide_location ? "" : (basics.location ?? ""),
			avatar_media_id: mask.hide_avatar ? "" : (basics.avatar_media_id ?? ""),
			avatar_url: mask.hide_avatar ? "" : (basics.avatar_url ?? ""),
			personal_info: mask.show_personal_info ? (basics.personal_info ?? []) : [],
			intent: hasIntent ? intent : null,
		},
		sections: (doc.sections ?? [])
			.filter((sec) => sec.visible && !hiddenSections.has(sec.id))
			.map((sec) => ({
				...sec,
				items: (sec.items ?? [])
					.filter((item) => item.visible)
					.map((item) => {
						const useAlias = Boolean(mask.alias_org && item.public_alias?.trim());
						return {
							...item,
							title: useAlias
								? (item.public_alias?.trim() ?? item.title)
								: item.title,
							org_note: useAlias ? "" : (item.org_note ?? ""),
							public_alias: "",
							bullets: filterVisibleBullets(item.bullets, hiddenBullets),
							sub_projects: filterVisibleSubProjects(
								item.sub_projects,
								hiddenBullets,
							),
							roles: (item.roles ?? [])
								.filter((r) => !r.hidden)
								.map((r) => ({
									...r,
									bullets: filterVisibleBullets(r.bullets, hiddenBullets),
									sub_projects: filterVisibleSubProjects(
										r.sub_projects,
										hiddenBullets,
									),
								})),
							links: (item.links ?? []).map((lk) => ({
								...lk,
								url: lk.is_private ? "" : (lk.url ?? ""),
							})),
						};
					}),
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

export interface ResumePublishCheck {
	status: "ok" | "warn" | "error";
	title: string;
	detail?: string;
}

/**
 * 生成发布前完整性检查清单（含阻断项与非阻断建议）。
 */
export function evaluateResumePublishChecks(doc: ResumeDocument): {
	checks: ResumePublishCheck[];
	canPublish: boolean;
} {
	const checks: ResumePublishCheck[] = [];
	const hasName = Boolean(doc.basics.name?.trim());
	checks.push(
		hasName
			? { status: "ok", title: "已填写姓名与个人定位" }
			: { status: "error", title: "尚未填写姓名", detail: "发布前必须填写姓名或对外署名" },
	);

	const visibleSections = (doc.sections ?? []).filter((s) => s.visible);
	const visibleItemsCount = visibleSections.reduce(
		(acc, s) => acc + (s.items ?? []).filter((i) => i.visible).length,
		0,
	);
	const hasBody = Boolean(doc.basics.summary_md?.trim()) || visibleItemsCount > 0;
	checks.push(
		hasBody
			? {
					status: "ok",
					title: `${visibleSections.length} 个可见区块，共 ${visibleItemsCount} 条记录`,
				}
			: {
					status: "error",
					title: "正文内容为空",
					detail: "请至少填写个人简介或一条可见经历内容",
				},
	);

	const hasContact = Boolean(
		doc.basics.email?.trim() || doc.basics.phone?.trim() || doc.basics.website?.trim(),
	);
	if (!hasContact) {
		checks.push({
			status: "warn",
			title: "尚未填写联系方式",
			detail: "不影响发布，建议至少填写邮箱方便对方联系",
		});
	}

	const projectsWithoutResult: string[] = [];
	for (const sec of visibleSections) {
		if (sec.type !== "projects") continue;
		for (const item of sec.items ?? []) {
			if (!item.visible || !item.title.trim()) continue;
			const hasRes =
				(item.bullets ?? []).some(
					(b) => !b.hidden && (b.kind === "res" || /\d/.test(b.text)),
				) || Boolean(item.metrics?.trim());
			if (!hasRes) {
				projectsWithoutResult.push(item.title.trim());
			}
		}
	}
	if (projectsWithoutResult.length > 0) {
		checks.push({
			status: "warn",
			title: `「${projectsWithoutResult[0]}」还没有量化指标或结果`,
			detail: "不影响发布，建议补一条带数字的结果",
		});
	}

	return {
		checks,
		canPublish: checks.every((c) => c.status !== "error"),
	};
}

export interface ResumeDiffLine {
	kind: "add" | "mod" | "del";
	text: string;
}

/**
 * 计算工作稿相较于上一发布版本的简要变更摘要（供发布弹窗展示）。
 */
export function summarizeResumeChanges(
	draft: ResumeDocument,
	published: ResumeDocument | null,
	draftTpl: ResumeTemplateId,
	pubTpl?: ResumeTemplateId,
): ResumeDiffLine[] {
	if (!published) {
		return [{ kind: "add", text: "首次发布，将生成第 1 版历史快照" }];
	}
	const lines: ResumeDiffLine[] = [];
	if (pubTpl && draftTpl !== pubTpl) {
		lines.push({
			kind: "mod",
			text: `模板：${getResumeTemplateName(pubTpl)} → ${getResumeTemplateName(draftTpl)}`,
		});
	}
	if (
		draft.basics.name !== published.basics.name ||
		draft.basics.headline !== published.basics.headline ||
		draft.basics.summary_md !== published.basics.summary_md
	) {
		lines.push({ kind: "mod", text: "更新了个人信息或简介" });
	}

	const pubMap = new Map((published.sections ?? []).map((s) => [s.id, s]));
	const draftIds = new Set((draft.sections ?? []).map((s) => s.id));
	for (const sec of draft.sections ?? []) {
		const prev = pubMap.get(sec.id);
		if (!prev) {
			lines.push({ kind: "add", text: `新增区块「${sec.title}」` });
		} else if (JSON.stringify(sec) !== JSON.stringify(prev)) {
			const diffItems = (sec.items?.length ?? 0) - (prev.items?.length ?? 0);
			if (diffItems > 0) {
				lines.push({ kind: "add", text: `「${sec.title}」新增 ${diffItems} 条记录` });
			} else if (diffItems < 0) {
				lines.push({
					kind: "del",
					text: `「${sec.title}」移除 ${Math.abs(diffItems)} 条记录`,
				});
			} else {
				lines.push({ kind: "mod", text: `更新了「${sec.title}」的内容` });
			}
		}
	}
	for (const prev of published.sections ?? []) {
		if (!draftIds.has(prev.id)) {
			lines.push({ kind: "del", text: `移除区块「${prev.title}」` });
		}
	}

	return lines.length > 0
		? lines.slice(0, 6)
		: [{ kind: "mod", text: "更新了排版样式或细微字段" }];
}

export interface SelectableBulletGroup {
	groupTitle: string;
	bullets: { id: string; text: string; kind: ResumeBulletKind }[];
}

/**
 * 提取文档中所有可在分享视角中单独挑选显示的要点（排除配对的「方案」，隐藏难点时自动隐藏方案）。
 */
export function collectSelectableBullets(doc: ResumeDocument): SelectableBulletGroup[] {
	const groups: SelectableBulletGroup[] = [];
	for (const sec of doc.sections ?? []) {
		if (!sec.visible) continue;
		for (const item of sec.items ?? []) {
			if (!item.visible) continue;
			if (item.roles?.length) {
				for (const role of item.roles) {
					if (role.hidden) continue;
					const bs = (role.bullets ?? [])
						.filter((b) => !b.hidden && b.kind !== "sol" && b.text.trim())
						.map((b) => ({ id: b.id, text: b.text, kind: b.kind }));
					for (const sub of role.sub_projects ?? []) {
						if (sub.hidden) continue;
						for (const b of sub.bullets ?? []) {
							if (!b.hidden && b.kind !== "sol" && b.text.trim()) {
								bs.push({ id: b.id, text: b.text, kind: b.kind });
							}
						}
					}
					if (bs.length > 0) {
						groups.push({
							groupTitle: [item.title, role.title].filter(Boolean).join(" · "),
							bullets: bs,
						});
					}
				}
			} else {
				const bs = (item.bullets ?? [])
					.filter((b) => !b.hidden && b.kind !== "sol" && b.text.trim())
					.map((b) => ({ id: b.id, text: b.text, kind: b.kind }));
				if (bs.length > 0) {
					groups.push({
						groupTitle: item.title || sec.title,
						bullets: bs,
					});
				}
			}
		}
	}
	return groups;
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
