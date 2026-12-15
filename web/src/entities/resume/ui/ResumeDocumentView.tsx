import {
	type CSSProperties,
	type KeyboardEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	DEFAULT_RESUME_ACCENT_COLOR,
	formatResumeDateRange,
	isSafeResumeHref,
	RESUME_LINK_KIND_LABELS,
	resumeBlockKey,
} from "../model/helpers";
import type {
	ResumeBullet,
	ResumeBulletKind,
	ResumeDocument,
	ResumeSection,
	ResumeSectionItem,
	ResumeTemplateId,
	ResumeThemeConfig,
	ResumeTypedLink,
} from "../model/types";
import { ResumeMarkdown } from "./ResumeMarkdown";
import {
	type BlockMetrics,
	type PlacedPaperSlice,
	packMainSlices,
	placeSlices,
} from "./resumePagination";
import "./resume-paper.css";

export interface ResumePaginationInfo {
	/** 当前实际分页总页数 */
	count: number;
	/** 最后一页内容占比（0–1），用于提示压缩版面 */
	fill: number;
}

export interface ResumeDocumentViewProps {
	/** 要渲染的结构化简历文档 */
	document: ResumeDocument;
	/** 七套 A4 排版模板之一，未知值平稳回退至 classic-mono */
	templateId?: ResumeTemplateId;
	/** 排版主题与页边距配置 */
	themeConfig: ResumeThemeConfig;
	/** 语言代码，用于日期「至今 / Present」本地化 */
	locale?: string;
	/** 纸面缩放倍数（如工作区缩略图 0.3、预览区自适应、公开页 1） */
	zoom?: number;
	/** 多页排列方向：纵向叠加或横向并排 */
	dir?: "column" | "row";
	/** 多页间距（像素） */
	gap?: number;
	/** 为 true 时隐藏纸张外阴影（适合嵌在缩略图容器内） */
	flat?: boolean;
	/** 仅渲染第一页（适合缩略图展示，避免生成多余离屏页） */
	firstPageOnly?: boolean;
	/** 可选页脚水印（如「仅供某某查看」） */
	watermark?: string;
	/** 编辑器联动：当前选中的区块或条目 ID */
	selectedBlockId?: string;
	/** 编辑器联动：当前悬停的区块或条目 ID */
	hoveredBlockId?: string;
	/** 编辑器联动：点击纸面某块时回调 (sectionId, blockId) */
	onPickBlock?: (sectionId: string, blockId: string) => void;
	/** 分页实测结果变化时回调 */
	onPaginationChange?: (info: ResumePaginationInfo) => void;
	/** 兼容旧调用的保留属性 */
	showPageBreakGuide?: boolean;
}

const TEMPLATE_CLASS: Record<ResumeTemplateId, string> = {
	"classic-mono": "rp-t-c",
	"editorial-split": "rp-t-e",
	"compact-ats": "rp-t-a",
	"airy-grid": "rp-t-y",
	timeline: "rp-t-l",
	"soft-band": "rp-t-b",
	"serif-center": "rp-t-m",
};

const FONT_SCALE_FACTOR: Record<ResumeThemeConfig["font_scale"], number> = {
	compact: 0.92,
	normal: 1,
	relaxed: 1.07,
};

const BULLET_PREFIX_LABEL: Record<ResumeBulletKind, string> = {
	bg: "背景",
	hard: "难点",
	sol: "方案",
	res: "",
	do: "",
};

const SIDEBAR_SECTION_TYPES = new Set<ResumeSection["type"]>([
	"skills",
	"languages",
	"certifications",
	"education",
]);

interface ContactEntry {
	key: string;
	text: string;
	href?: string;
	iconPath: string;
}

interface OrgHeader {
	name: string;
	note: string;
	span: string;
	cont?: boolean;
}

interface PaperBlock {
	id: string;
	sliceKey?: string;
	isFirstSlice?: boolean;
	isLastSlice?: boolean;
	sectionKey?: string;
	secId: string;
	secTitle?: string;
	no?: string;
	lab?: string;
	sfirst?: boolean;
	gap?: string;
	gid?: string;
	orgObj?: OrgHeader;
	org?: OrgHeader | null;
	cont?: boolean;
	kind:
		| "head"
		| "intent"
		| "sum"
		| "row-role"
		| "row-subp"
		| "row-item"
		| "row-skills"
		| "row-list"
		| "side-head"
		| "side-kv"
		| "side-skills"
		| "side-list";
	title?: string;
	kv?: { k: string; v: string }[];
	skills?: { g: string; v: string }[];
	/** 专业技能是否包含完整语句描述（true 时用要点列表呈现，false 走紧凑两列标签表） */
	skillsProse?: boolean;
	listRows?: { t: string; s: string; d: string }[];
	role?: {
		title: string;
		dept: string;
		meta: string;
		date: string;
		sum: string;
		tags: string[];
		bullets: ResumeBullet[];
		descriptionMd?: string;
	};
	subp?: {
		title: string;
		sub: string;
		date: string;
		bullets: ResumeBullet[];
	};
	tagsAfter?: string[];
	item?: {
		title: string;
		sub: string;
		date: string;
		meta: string;
		metrics: string;
		tags: string[];
		links: ResumeTypedLink[];
		url?: string;
		bullets: ResumeBullet[];
		descriptionMd: string;
	};
}

interface PagePlan {
	main: PlacedPaperSlice[][];
	side: string[][];
	count: number;
	fill: number;
}

function getBlockBullets(b: PaperBlock): ResumeBullet[] {
	return b.item?.bullets ?? b.role?.bullets ?? b.subp?.bullets ?? [];
}

function getPairedHardIndices(bullets: ResumeBullet[]): Set<number> {
	const paired = new Set<number>();
	for (let i = 0; i < bullets.length - 1; i++) {
		if (bullets[i]?.kind === "hard" && bullets[i + 1]?.kind === "sol") {
			paired.add(i);
		}
	}
	return paired;
}

const INLINE_TOKEN_RE = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;

/** 渲染单行安全 Markdown（粗体、斜体、行内代码、安全链接），绝不使用 dangerouslySetInnerHTML */
function renderInlineSafeText(text: string): ReactNode {
	if (!text) return null;
	const parts = text.split(INLINE_TOKEN_RE);
	return parts.map((part, idx) => {
		if (!part) return null;
		const key = `${idx}-${part.slice(0, 8)}`;
		if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
			return (
				<span key={key} className="rp-bb">
					{part.slice(2, -2)}
				</span>
			);
		}
		if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
			return <em key={key}>{part.slice(1, -1)}</em>;
		}
		if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
			return <code key={key}>{part.slice(1, -1)}</code>;
		}
		const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
		if (linkMatch) {
			const label = linkMatch[1] ?? "";
			const href = (linkMatch[2] ?? "").trim();
			if (isSafeResumeHref(href)) {
				return (
					<a key={key} href={href} target="_blank" rel="noopener noreferrer">
						{label}
					</a>
				);
			}
			return <span key={key}>{label}</span>;
		}
		return <span key={key}>{part}</span>;
	});
}

function buildContacts(doc: ResumeDocument): ContactEntry[] {
	const b = doc.basics;
	const out: ContactEntry[] = [];
	if (b.email?.trim()) {
		out.push({
			key: "email",
			text: b.email.trim(),
			href: `mailto:${b.email.trim()}`,
			iconPath: "M4 5h16v14H4zM4 7l8 6 8-6",
		});
	}
	if (b.phone?.trim()) {
		out.push({
			key: "phone",
			text: b.phone.trim(),
			iconPath:
				"M5 4h4l2 5-3 2a11 11 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2",
		});
	}
	if (b.wechat?.trim()) {
		out.push({
			key: "wechat",
			text: b.wechat.trim().startsWith("微信") ? b.wechat.trim() : `微信 ${b.wechat.trim()}`,
			iconPath:
				"M8 14a6 5 0 1 1 4.5 2.2L9 18l.6-2.6A5 5 0 0 1 8 14zM14.5 18.5A5 4.2 0 1 0 19 12",
		});
	}
	if (b.location?.trim()) {
		out.push({
			key: "location",
			text: b.location.trim(),
			iconPath:
				"M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
		});
	}
	if (b.website?.trim()) {
		const raw = b.website.trim();
		out.push({
			key: "website",
			text: raw.replace(/^https?:\/\//, "").replace(/\/$/, ""),
			href: isSafeResumeHref(raw) ? raw : undefined,
			iconPath:
				"M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18",
		});
	}
	for (const l of b.links ?? []) {
		const label = l.label?.trim() || l.url?.trim().replace(/^https?:\/\//, "") || "";
		if (!label) continue;
		out.push({
			key: l.id,
			text:
				l.url && !l.label
					? l.url.replace(/^https?:\/\//, "").replace(/\/$/, "")
					: l.label.trim(),
			href: l.url && isSafeResumeHref(l.url) ? l.url : undefined,
			iconPath:
				"M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",
		});
	}
	return out;
}

function buildIntentKV(doc: ResumeDocument): { k: string; v: string }[] {
	const it = doc.basics.intent;
	if (!it) return [];
	const rows: { k: string; v: string }[] = [];
	if (it.role?.trim()) rows.push({ k: "期望岗位", v: it.role.trim() });
	if (it.city?.trim()) rows.push({ k: "期望城市", v: it.city.trim() });
	if (it.availability?.trim()) rows.push({ k: "到岗", v: it.availability.trim() });
	if (it.salary?.trim()) rows.push({ k: "期望薪资", v: it.salary.trim() });
	if (it.work_type?.trim()) rows.push({ k: "工作形式", v: it.work_type.trim() });
	return rows;
}

function isSimpleListSection(sec: ResumeSection): boolean {
	if (
		sec.type !== "languages" &&
		sec.type !== "certifications" &&
		sec.type !== "awards" &&
		sec.type !== "publications"
	) {
		return false;
	}
	return sec.items.every(
		(it) => !(it.bullets && it.bullets.length > 0) && !it.description_md?.trim(),
	);
}

function formatItemSpan(item: ResumeSectionItem, locale: string): string {
	const direct = formatResumeDateRange(item.start_date, item.end_date, item.is_current, locale);
	if (direct) return direct;
	const roles = (item.roles ?? []).filter((r) => !r.hidden);
	if (roles.length < 2) return "";
	const earliest = roles[roles.length - 1]?.start_date;
	const latest = roles[0];
	return formatResumeDateRange(earliest, latest?.end_date, latest?.is_current, locale);
}

function hasSkillProse(sec: ResumeSection): boolean {
	return sec.items.some((it) => Boolean(it.description_md?.trim()));
}

function buildSkillRows(sec: ResumeSection): { g: string; v: string }[] {
	const prose = hasSkillProse(sec);
	return sec.items.map((it) => ({
		g: prose ? it.title.trim() : it.title || "技能",
		v:
			it.description_md?.trim() ||
			(it.tags?.length > 0 ? it.tags.join(" · ") : it.subtitle?.trim() || ""),
	}));
}

function buildPaperBlocks(
	doc: ResumeDocument,
	split: boolean,
	locale: string,
): { blocks: Record<string, PaperBlock>; main: string[]; side: string[] } {
	const blocks: Record<string, PaperBlock> = {};
	const main: string[] = [];
	const side: string[] = [];
	const add = (target: string[], b: PaperBlock) => {
		blocks[b.id] = b;
		target.push(b.id);
	};

	const visibleSections = (doc.sections ?? [])
		.filter((s) => s.visible)
		.map((s) => ({
			...s,
			items: (s.items ?? []).filter((i) => i.visible),
		}))
		.filter((s) => s.items.length > 0);

	const intentKV = buildIntentKV(doc);
	const personalKV = (doc.basics.personal_info ?? [])
		.filter((kv) => kv.label.trim() || kv.value.trim())
		.map((kv) => ({ k: kv.label.trim(), v: kv.value.trim() }));

	const mainSections = split
		? visibleSections.filter((s) => !SIDEBAR_SECTION_TYPES.has(s.type))
		: visibleSections;
	const sideSections = split
		? visibleSections.filter((s) => SIDEBAR_SECTION_TYPES.has(s.type))
		: [];

	if (split) {
		add(side, { id: "head", secId: "basics", kind: "side-head" });
		if (personalKV.length > 0) {
			add(side, {
				id: "spers",
				secId: "basics",
				kind: "side-kv",
				title: "个人信息",
				kv: personalKV,
			});
		}
		if (intentKV.length > 0) {
			add(side, {
				id: "intent",
				secId: "intent",
				kind: "side-kv",
				title: "求职意向",
				kv: intentKV,
			});
		}
		for (const sec of sideSections) {
			const sectionKey = resumeBlockKey(sec.id);
			if (sec.type === "skills") {
				add(side, {
					id: sectionKey,
					secId: sec.id,
					kind: "side-skills",
					title: sec.title,
					skills: buildSkillRows(sec),
				});
			} else {
				add(side, {
					id: sectionKey,
					secId: sec.id,
					kind: "side-list",
					title: sec.title,
					listRows: sec.items.map((it) => ({
						t: it.title,
						s: [it.subtitle, it.team_info].filter(Boolean).join(" · "),
						d: formatResumeDateRange(it.start_date, it.end_date, it.is_current, locale),
					})),
				});
			}
		}
		if (doc.basics.summary_md?.trim()) {
			add(main, { id: "sum", secId: "basics", kind: "sum", gap: "" });
		}
	} else {
		add(main, { id: "head", secId: "basics", kind: "head", gap: "" });
		if (intentKV.length > 0) {
			add(main, { id: "intent", secId: "intent", kind: "intent", kv: intentKV, gap: "" });
		}
		if (doc.basics.summary_md?.trim()) {
			add(main, { id: "sum", secId: "basics", kind: "sum", gap: "" });
		}
	}

	mainSections.forEach((sec, secIdx) => {
		const sectionKey = resumeBlockKey(sec.id);
		const no = String(secIdx + 1).padStart(2, "0");
		let first = true;
		const pushRow = (
			block: Omit<PaperBlock, "secId" | "secTitle" | "no" | "lab" | "sfirst" | "gap">,
			gapCls: string,
		) => {
			add(main, {
				...block,
				secId: sec.id,
				sectionKey,
				secTitle: sec.title,
				no,
				lab: first ? sec.title : "",
				sfirst: first,
				gap: first ? "rp-g1" : gapCls,
			});
			first = false;
		};

		if (sec.type === "experience") {
			for (const item of sec.items) {
				const visibleRoles = (item.roles ?? []).filter((r) => !r.hidden);
				if (visibleRoles.length > 0) {
					const orgObj: OrgHeader = {
						name: item.title,
						note: item.org_note ?? "",
						span: visibleRoles.length > 1 ? formatItemSpan(item, locale) : "",
					};
					visibleRoles.forEach((role, ri) => {
						const visibleSubs = (role.sub_projects ?? []).filter((sp) => !sp.hidden);
						const roleMeta = [role.employment_type, role.location, role.team_info]
							.filter(Boolean)
							.join(" · ");
						const roleTags = (role.tags ?? []).filter(Boolean);
						pushRow(
							{
								id: resumeBlockKey(sec.id, item.id, role.id),
								kind: "row-role",
								gid: item.id,
								orgObj,
								org: ri === 0 ? { ...orgObj, cont: false } : null,
								role: {
									title: role.title,
									dept: role.department ?? "",
									meta: roleMeta,
									date: formatResumeDateRange(
										role.start_date,
										role.end_date,
										role.is_current,
										locale,
									),
									sum: role.summary_md ?? "",
									tags: visibleSubs.length > 0 ? [] : roleTags,
									bullets: (role.bullets ?? []).filter((b) => !b.hidden),
								},
							},
							ri === 0 ? "rp-g2" : "rp-g3",
						);
						visibleSubs.forEach((sp, si) => {
							pushRow(
								{
									id: resumeBlockKey(sec.id, item.id, role.id, sp.id),
									kind: "row-subp",
									gid: item.id,
									orgObj: { name: item.title, note: "", span: "" },
									org: null,
									subp: {
										title: sp.title,
										sub: sp.subtitle ?? "",
										date: formatResumeDateRange(
											sp.start_date,
											sp.end_date,
											sp.is_current,
											locale,
										),
										bullets: (sp.bullets ?? []).filter((b) => !b.hidden),
									},
									tagsAfter: si === visibleSubs.length - 1 ? roleTags : [],
								},
								"rp-g3",
							);
						});
					});
				} else {
					const meta = [item.employment_type, item.location, item.team_info]
						.filter(Boolean)
						.join(" · ");
					const orgObj: OrgHeader = {
						name: item.title,
						note: item.org_note ?? "",
						span: "",
					};
					pushRow(
						{
							id: resumeBlockKey(sec.id, item.id),
							kind: "row-role",
							gid: item.id,
							orgObj,
							org: item.subtitle ? { ...orgObj, cont: false } : null,
							role: {
								title: item.subtitle || item.title,
								dept: "",
								meta,
								date: formatResumeDateRange(
									item.start_date,
									item.end_date,
									item.is_current,
									locale,
								),
								sum: "",
								tags: (item.tags ?? []).filter(Boolean),
								bullets: (item.bullets ?? []).filter((b) => !b.hidden),
								descriptionMd: item.description_md ?? "",
							},
						},
						"rp-g2",
					);
				}
			}
		} else if (sec.type === "skills") {
			pushRow(
				{
					id: sectionKey,
					kind: "row-skills",
					skills: buildSkillRows(sec),
					skillsProse: hasSkillProse(sec),
				},
				"rp-g2",
			);
		} else if (isSimpleListSection(sec)) {
			pushRow(
				{
					id: sectionKey,
					kind: "row-list",
					listRows: sec.items.map((it) => ({
						t: it.title,
						s: it.subtitle,
						d: formatResumeDateRange(it.start_date, it.end_date, it.is_current, locale),
					})),
				},
				"rp-g2",
			);
		} else {
			for (const item of sec.items) {
				const meta = [item.team_info, item.location].filter(Boolean).join(" · ");
				pushRow(
					{
						id: resumeBlockKey(sec.id, item.id),
						kind: "row-item",
						item: {
							title: item.title,
							sub: item.subtitle,
							date: formatResumeDateRange(
								item.start_date,
								item.end_date,
								item.is_current,
								locale,
							),
							meta,
							metrics: item.metrics ?? "",
							tags: (item.tags ?? []).filter(Boolean),
							links: item.links ?? [],
							url: item.url,
							bullets: (item.bullets ?? []).filter((b) => !b.hidden),
							descriptionMd: item.description_md ?? "",
						},
					},
					"rp-g2",
				);
			}
		}
	});

	return { blocks, main, side };
}

function placeBlocks(
	ids: string[],
	planned: string[][] | undefined,
	blocks: Record<string, PaperBlock>,
): string[][] {
	const pages = (planned && planned.length > 0 ? planned : [[]]).map((pg) =>
		pg.filter((id) => Boolean(blocks[id])),
	);
	const seen = new Set<string>();
	for (const pg of pages) {
		for (const id of pg) seen.add(id);
	}
	const lastPage = pages[pages.length - 1];
	if (lastPage) {
		for (const id of ids) {
			if (!seen.has(id)) lastPage.push(id);
		}
	}
	const orderMap = new Map<string, number>();
	ids.forEach((id, i) => {
		orderMap.set(id, i);
	});
	const flat: [string, number][] = [];
	pages.forEach((pg, pi) => {
		for (const id of pg) flat.push([id, pi]);
	});
	flat.sort((a, b) => (orderMap.get(a[0]) ?? 0) - (orderMap.get(b[0]) ?? 0));
	const out: string[][] = pages.map(() => []);
	let lastIdx = 0;
	for (const [id, pi] of flat) {
		const target = Math.max(pi, lastIdx);
		out[target]?.push(id);
		lastIdx = target;
	}
	return out.filter((pg, idx) => pg.length > 0 || idx === 0);
}

function TagList({ tags }: { tags: string[] }) {
	if (!tags.length) return null;
	return (
		<div className="rp-tg">
			{tags.map((t, i) => (
				<span key={`${t}-${i}`} className="rp-tag">
					{t}
				</span>
			))}
		</div>
	);
}

function BulletList({ bullets }: { bullets: ResumeBullet[] }) {
	if (!bullets.length) return null;
	return (
		<ul className="rp-ul" data-part="bullets">
			{bullets.map((b, i) => {
				const isBg = b.kind === "bg";
				const isConsecutiveBg = isBg && i > 0 && bullets[i - 1]?.kind === "bg";
				const next = bullets[i + 1];
				const isGroupEnd =
					Boolean(next) &&
					((isBg && next?.kind !== "bg") ||
						(!isBg && b.kind !== "hard" && b.kind !== "sol" && next?.kind === "hard"));
				const prefix = isConsecutiveBg ? "" : (BULLET_PREFIX_LABEL[b.kind] ?? "");
				const liClasses = [
					isBg ? "rp-bg" : "",
					b.kind === "hard" ? "rp-hard" : "",
					b.kind === "sol" ? "rp-sol" : "",
					isGroupEnd ? "rp-grp-end" : "",
				]
					.filter(Boolean)
					.join(" ");
				return (
					<li key={b.id} className={liClasses || undefined} data-bid={b.id}>
						{prefix && <span className={`rp-lb rp-lb-${b.kind}`}>{prefix}</span>}
						<span>{renderInlineSafeText(b.text)}</span>
					</li>
				);
			})}
		</ul>
	);
}

const GENERIC_LINK_LABELS = new Set(["线上访问", "在线访问", "线上地址", "链接", "项目链接"]);

function formatDisplayUrl(raw: string): string {
	return raw
		.trim()
		.replace(/^https?:\/\//i, "")
		.replace(/^www\./i, "")
		.replace(/\/$/, "");
}

function resolveItemLinks(links: ResumeTypedLink[], fallbackUrl?: string): ResumeTypedLink[] {
	if (links.length > 0) return links;
	if (fallbackUrl && isSafeResumeHref(fallbackUrl)) {
		return [{ id: "fallback-url", kind: "live", label: "", url: fallbackUrl }];
	}
	return [];
}

function LinkChip({ link }: { link: ResumeTypedLink }) {
	const kindLabel = RESUME_LINK_KIND_LABELS[link.kind] ?? "链接";
	const rawLabel = link.label.trim();
	if (link.is_private) {
		return (
			<span className="rp-link-chip is-priv">
				<svg
					width="9"
					height="9"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					strokeWidth="2.2"
					strokeLinecap="round"
					strokeLinejoin="round"
					aria-hidden="true"
				>
					<rect x="3" y="11" width="18" height="11" rx="2" />
					<path d="M7 11V7a5 5 0 0 1 10 0v4" />
				</svg>
				<span>{`${rawLabel || kindLabel}（私有）`}</span>
			</span>
		);
	}
	const shortUrl = link.url ? formatDisplayUrl(link.url) : "";
	const showLabel =
		Boolean(rawLabel) &&
		(!shortUrl ||
			(!GENERIC_LINK_LABELS.has(rawLabel) &&
				!shortUrl.toLowerCase().startsWith(rawLabel.toLowerCase())));
	const displayText = shortUrl
		? showLabel
			? `${rawLabel} · ${shortUrl}`
			: shortUrl
		: rawLabel || kindLabel;

	if (link.url && isSafeResumeHref(link.url)) {
		return (
			<a className="rp-link-chip" href={link.url} target="_blank" rel="noopener noreferrer">
				<svg
					width="9"
					height="9"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					strokeWidth="2.2"
					strokeLinecap="round"
					strokeLinejoin="round"
					aria-hidden="true"
				>
					<path d="M7 17L17 7M9 7h8v8" />
				</svg>
				<span>{displayText}</span>
			</a>
		);
	}
	return <span className="rp-link-chip">{displayText}</span>;
}

function TypedLinksRow({ links }: { links: ResumeTypedLink[] }) {
	if (links.length === 0) return null;
	return (
		<div className="rp-lk">
			{links.map((lk) => (
				<LinkChip key={lk.id} link={lk} />
			))}
		</div>
	);
}

/**
 * 简历纸面单一真相源组件（`ResumePaper` / `ResumeDocumentView`）。
 *
 * 服务工作区缩略图、文档编辑器实时预览、公开页、私密链接与打印路由。
 * 内置七套排版模板与按实测高度自动分页引擎，站点暗色模式下始终输出亮色白纸。
 */
export function ResumePaper({
	document: doc,
	templateId = "classic-mono",
	themeConfig,
	locale = "zh-CN",
	zoom = 1,
	dir = "column",
	gap = 24,
	flat = false,
	firstPageOnly = false,
	watermark = "",
	selectedBlockId = "",
	hoveredBlockId = "",
	onPickBlock,
	onPaginationChange,
}: ResumeDocumentViewProps) {
	const rootRef = useRef<HTMLDivElement>(null);
	const planKeyRef = useRef("");
	const lastReportRef = useRef("");
	const cacheSigRef = useRef("");
	const bulletHeightCacheRef = useRef<Map<string, number>>(new Map());
	const tailHeightCacheRef = useRef<Map<string, number>>(new Map());
	const [plan, setPlan] = useState<PagePlan | null>(null);

	const resolvedTpl: ResumeTemplateId =
		templateId && templateId in TEMPLATE_CLASS ? templateId : "classic-mono";
	const split = resolvedTpl === "editorial-split";
	const accent = themeConfig.accent_color || DEFAULT_RESUME_ACCENT_COLOR;
	const fs = FONT_SCALE_FACTOR[themeConfig.font_scale] ?? 1;
	const defaultMargin = resolvedTpl === "compact-ats" ? 12 : 14;
	const mm = Math.max(8, Math.min(24, themeConfig.page_margin_mm || defaultMargin));
	const mg = Math.round(mm * 3.7795);
	const isLetter = themeConfig.paper_size === "Letter";
	const pw = isLetter ? 816 : 794;
	const ph = isLetter ? 1056 : 1123;

	const contacts = useMemo(() => buildContacts(doc), [doc]);
	const personalList = useMemo(
		() => (doc.basics.personal_info ?? []).filter((kv) => kv.label.trim() || kv.value.trim()),
		[doc.basics.personal_info],
	);

	const layout = useMemo(() => buildPaperBlocks(doc, split, locale), [doc, split, locale]);

	const bulletCounts = useMemo(() => {
		const counts: Record<string, number> = {};
		for (const id of layout.main) {
			const b = layout.blocks[id];
			counts[id] = b ? getBlockBullets(b).length : 0;
		}
		return counts;
	}, [layout]);

	// 字体、模板、字号、纸张与缩放变化均可能改变块实测高度
	const layoutSignature = `${resolvedTpl}:${fs}:${mg}:${pw}:${ph}:${zoom}`;

	const onPaginationChangeRef = useRef(onPaginationChange);
	onPaginationChangeRef.current = onPaginationChange;

	const measure = useCallback(() => {
		const root = rootRef.current;
		if (!root) return;
		if (cacheSigRef.current !== layoutSignature) {
			cacheSigRef.current = layoutSignature;
			bulletHeightCacheRef.current.clear();
			tailHeightCacheRef.current.clear();
		}

		const refEl = root.querySelector<HTMLElement>("[data-ref]");
		const k = refEl?.offsetHeight ? 1000 / refEl.offsetHeight : 1;
		const elsById = new Map<string, HTMLElement[]>();
		let anyMeasured = false;
		root.querySelectorAll<HTMLElement>("[data-b]").forEach((el) => {
			const id = el.getAttribute("data-b");
			if (!id) return;
			const h = el.offsetHeight * k;
			if (h > 0) anyMeasured = true;
			const list = elsById.get(id);
			if (list) list.push(el);
			else elsById.set(id, [el]);
		});
		if (!anyMeasured) return;

		// 探测当前模板的区块标题是否纵向堆叠在内容上方（classic-mono 在左侧列，不占纵向高度）
		let stackedLabH = 0;
		root.querySelectorAll<HTMLElement>(".rp-row").forEach((row) => {
			if (stackedLabH > 0) return;
			const labEl = row.querySelector<HTMLElement>(':scope > [data-part="lab"]');
			const bodyEl = row.querySelector<HTMLElement>(':scope > [data-part="body"]');
			if (
				labEl &&
				bodyEl &&
				labEl.offsetHeight > 0 &&
				labEl.offsetTop + labEl.offsetHeight <= bodyEl.offsetTop + 2
			) {
				stackedLabH = (bodyEl.offsetTop - labEl.offsetTop) * k;
			}
		});

		const nominalGapPx = (gapCls?: string) => {
			if (gapCls === "rp-g1") return (resolvedTpl === "compact-ats" ? 12 : 20) * fs;
			if (gapCls === "rp-g2") return (resolvedTpl === "compact-ats" ? 8 : 16) * fs;
			if (gapCls === "rp-g3") return 7 * fs;
			return 0;
		};

		const metricsMap: Record<string, BlockMetrics> = {};
		for (const id of layout.main) {
			const block = layout.blocks[id];
			const els = elsById.get(id) ?? [];
			const bullets = block ? getBlockBullets(block) : [];
			if (!block || bullets.length === 0) {
				const h = els[0] ? els[0].offsetHeight * k : 0;
				metricsMap[id] = {
					totalHeight: h,
					headHeight: h,
					contHeadHeight: h,
					tailHeight: 0,
					bulletHeights: [],
				};
				continue;
			}

			const measuredBullets = new Map<string, number>();
			for (const el of els) {
				el.querySelectorAll<HTMLElement>("[data-bid]").forEach((li) => {
					const bid = li.getAttribute("data-bid");
					if (!bid) return;
					const cs = typeof window !== "undefined" ? window.getComputedStyle(li) : null;
					const marginY =
						(parseFloat(cs?.marginTop ?? "0") || 0) +
						(parseFloat(cs?.marginBottom ?? "0") || 0);
					const bh = (li.offsetHeight + marginY) * k;
					if (bh > 0) {
						measuredBullets.set(bid, bh);
						bulletHeightCacheRef.current.set(`${id}::${bid}`, bh);
					}
				});
			}

			let sumKnown = 0;
			let countKnown = 0;
			for (const bh of measuredBullets.values()) {
				sumKnown += bh;
				countKnown += 1;
			}
			const fallbackBulletH = countKnown > 0 ? sumKnown / countKnown : Math.round(19 * fs);
			const bulletHeights = bullets.map(
				(b) =>
					measuredBullets.get(b.id) ??
					bulletHeightCacheRef.current.get(`${id}::${b.id}`) ??
					fallbackBulletH,
			);

			const firstEl = els.find((el) => el.getAttribute("data-slice-first") === "1") ?? els[0];
			const lastEl = els.find((el) => el.getAttribute("data-slice-last") === "1");
			const contEl = els.find((el) => el.getAttribute("data-slice-cont") === "1");

			let tailHeight = tailHeightCacheRef.current.get(id) ?? 0;
			if (lastEl) {
				const tailEl = lastEl.querySelector<HTMLElement>('[data-part="tail"]');
				tailHeight = tailEl ? tailEl.offsetHeight * k : 0;
				tailHeightCacheRef.current.set(id, tailHeight);
			}

			let headHeight = 0;
			if (firstEl) {
				const ulEl = firstEl.querySelector<HTMLElement>('[data-part="bullets"]');
				const firstTailEl = firstEl.querySelector<HTMLElement>('[data-part="tail"]');
				headHeight = Math.max(
					0,
					firstEl.offsetHeight * k -
						(ulEl ? ulEl.offsetHeight * k : 0) -
						(firstTailEl ? firstTailEl.offsetHeight * k : 0),
				);
				// classic-mono 续页顶清除 gap 后比页中少一段顶距，补齐避免在页边界抖动
				if (stackedLabH === 0 && block.gap && !firstEl.classList.contains(block.gap)) {
					headHeight += nominalGapPx(block.gap);
				}
			}

			let contHeadHeight: number;
			if (contEl) {
				const contUlEl = contEl.querySelector<HTMLElement>('[data-part="bullets"]');
				const contTailEl = contEl.querySelector<HTMLElement>('[data-part="tail"]');
				contHeadHeight = Math.max(
					0,
					contEl.offsetHeight * k -
						(contUlEl ? contUlEl.offsetHeight * k : 0) -
						(contTailEl ? contTailEl.offsetHeight * k : 0),
				);
			} else {
				const titleEl = firstEl?.querySelector<HTMLElement>(
					'[data-part="ih"], [data-part="rh"]',
				);
				const orgEl = firstEl?.querySelector<HTMLElement>('[data-part="org"]');
				const titleH = titleEl ? titleEl.offsetHeight * k : Math.round(20 * fs);
				const orgH = block.orgObj
					? orgEl
						? orgEl.offsetHeight * k
						: Math.round(22 * fs)
					: 0;
				const subpPad = block.kind === "row-subp" ? 16 : 0;
				contHeadHeight = stackedLabH + orgH + titleH + 4 + subpPad;
			}

			let bulletsSum = 0;
			for (const bh of bulletHeights) bulletsSum += bh;

			metricsMap[id] = {
				totalHeight: headHeight + bulletsSum + tailHeight,
				headHeight,
				contHeadHeight,
				tailHeight,
				bulletHeights,
				pairedHardIndices: getPairedHardIndices(bullets),
			};
		}

		const packSide = (ids: string[], capFirst: number, capRest: number) => {
			const pages: string[][] = [[]];
			let used = 0;
			let cap = capFirst;
			for (const id of ids) {
				const el = elsById.get(id)?.[0];
				const h = el ? el.offsetHeight * k : 0;
				const current = pages[pages.length - 1];
				if (current && current.length > 0 && used + h > cap) {
					pages.push([]);
					used = 0;
					cap = capRest;
				}
				pages[pages.length - 1]?.push(id);
				used += h;
			}
			return { pages, fill: cap > 0 ? Math.min(1, used / cap) : 1 };
		};

		const contentH = ph - 2 * mg;
		let nextPlan: PagePlan;
		if (split) {
			const m = packMainSlices(layout.main, metricsMap, contentH - 4, contentH - 8);
			const s = packSide(layout.side, contentH - 4, contentH - 56 - 4);
			nextPlan = {
				main: m.pages,
				side: s.pages,
				count: Math.max(m.pages.length, s.pages.length),
				fill: m.pages.length >= s.pages.length ? m.fill : s.fill,
			};
		} else {
			const m = packMainSlices(layout.main, metricsMap, contentH - 4, contentH - 28 - 4);
			nextPlan = {
				main: m.pages,
				side: [],
				count: m.pages.length,
				fill: m.fill,
			};
		}

		const nextKey = JSON.stringify([nextPlan.main, nextPlan.side]);
		if (nextKey !== planKeyRef.current) {
			planKeyRef.current = nextKey;
			setPlan(nextPlan);
		}
		const repKey = `${nextPlan.count}:${Math.round(nextPlan.fill * 100)}`;
		if (repKey !== lastReportRef.current && onPaginationChangeRef.current) {
			lastReportRef.current = repKey;
			onPaginationChangeRef.current({ count: nextPlan.count, fill: nextPlan.fill });
		}
	}, [layout, split, ph, mg, fs, resolvedTpl, layoutSignature]);

	useLayoutEffect(() => {
		measure();
	}, [measure]);

	useEffect(() => {
		let cancelled = false;
		const run = () => {
			if (!cancelled) measure();
		};
		const t1 = window.setTimeout(run, 60);
		const t2 = window.setTimeout(run, 400);
		if (typeof globalThis.document !== "undefined" && "fonts" in globalThis.document) {
			void globalThis.document.fonts.ready.then(run);
		}
		return () => {
			cancelled = true;
			window.clearTimeout(t1);
			window.clearTimeout(t2);
		};
	}, [measure]);

	const mainPages = useMemo(
		() => placeSlices(layout.main, plan?.main, bulletCounts),
		[layout.main, plan, bulletCounts],
	);
	const sidePages = useMemo(
		() => (split ? placeBlocks(layout.side, plan?.side, layout.blocks) : []),
		[layout, plan, split],
	);

	const totalPages = Math.max(mainPages.length, sidePages.length || 1);
	const renderPageCount = firstPageOnly ? 1 : totalPages;
	const showFooter = totalPages > 1 || Boolean(watermark.trim());
	const runName = doc.basics.name?.trim() || "未填写姓名";
	const runHead = doc.basics.headline?.trim() || "";

	const rootStyle = {
		"--rp-ac": accent,
		"--rp-fs": String(fs),
		"--rp-mg": `${mg}px`,
		"--rp-pw": `${pw}px`,
		"--rp-ph": `${ph}px`,
		"--rp-gap": `${gap}px`,
		"--rp-sw": `${Math.round(240 * fs)}px`,
		zoom,
	} as CSSProperties;

	const renderBlockClass = (b: PaperBlock) => {
		const parts = ["rp-sec"];
		if (b.gap) parts.push(b.gap);
		if (onPickBlock) parts.push("rp-pk");
		if (selectedBlockId === b.id || selectedBlockId === b.sectionKey) {
			parts.push("rp-is-sel");
		} else if (hoveredBlockId === b.id || hoveredBlockId === b.sectionKey) {
			parts.push("rp-is-hov");
		}
		return parts.join(" ");
	};

	const makePickProps = (b: PaperBlock) => {
		if (!onPickBlock) return {};
		return {
			role: "button" as const,
			tabIndex: 0,
			onClick: (e: React.MouseEvent) => {
				e.stopPropagation();
				onPickBlock(b.secId, b.id);
			},
			onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					e.stopPropagation();
					onPickBlock(b.secId, b.id);
				}
			},
		};
	};

	const renderSideBlock = (b: PaperBlock) => (
		<div key={b.id} className={renderBlockClass(b)} data-b={b.id} {...makePickProps(b)}>
			{b.kind === "side-head" && (
				<div>
					{doc.basics.avatar_url && (
						<img
							className="rp-av"
							src={doc.basics.avatar_url}
							alt={`${runName}的头像`}
						/>
					)}
					<h1 className="rp-nm">
						<span>{runName}</span>
						{doc.basics.english_name && <small>{doc.basics.english_name}</small>}
					</h1>
					{runHead && <div className="rp-hl">{runHead}</div>}
					{contacts.length > 0 && (
						<div className="rp-sb">
							<div className="rp-h5">Contact</div>
							{contacts.map((c) => (
								<div key={c.key} className="rp-ci">
									<svg
										width="10"
										height="10"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										strokeWidth="2"
										strokeLinecap="round"
										strokeLinejoin="round"
										aria-hidden="true"
									>
										<path d={c.iconPath} />
									</svg>
									{c.href ? (
										<a href={c.href} target="_blank" rel="noopener noreferrer">
											{c.text}
										</a>
									) : (
										<span>{c.text}</span>
									)}
								</div>
							))}
						</div>
					)}
				</div>
			)}

			{b.kind === "side-kv" && b.kv && (
				<div className="rp-sb">
					<div className="rp-h5">{b.title}</div>
					<dl className="rp-skv" style={{ margin: 0 }}>
						{b.kv.map((row) => (
							<div key={`${row.k}-${row.v}`}>
								<dt>{row.k}</dt>
								<dd>{row.v}</dd>
							</div>
						))}
					</dl>
				</div>
			)}

			{b.kind === "side-skills" && b.skills && (
				<div className="rp-sb">
					<div className="rp-h5">{b.title}</div>
					{b.skills.map((sk, i) => (
						<div key={`${sk.g}-${i}`} className="rp-sg">
							<small>{sk.g}</small>
							<span>{sk.v}</span>
						</div>
					))}
				</div>
			)}

			{b.kind === "side-list" && b.listRows && (
				<div className="rp-sb">
					<div className="rp-h5">{b.title}</div>
					{b.listRows.map((row, i) => (
						<div key={`${row.t}-${i}`} className="rp-sl">
							<b>{row.t}</b>
							{row.s && <span>{row.s}</span>}
							{row.d && <span className="rp-mono">{row.d}</span>}
						</div>
					))}
				</div>
			)}
		</div>
	);

	const renderMainBlock = (b: PaperBlock) => {
		const isRow = b.kind.startsWith("row-");
		const isFirst = b.isFirstSlice !== false;
		const isLast = b.isLastSlice !== false;
		return (
			<div
				key={b.sliceKey ?? b.id}
				className={renderBlockClass(b)}
				data-b={b.id}
				data-slice-first={isFirst ? "1" : undefined}
				data-slice-last={isLast ? "1" : undefined}
				data-slice-cont={!isFirst ? "1" : undefined}
				{...makePickProps(b)}
			>
				{b.kind === "head" && (
					<div>
						<div className="rp-hd">
							<div>
								<h1 className="rp-nm">
									<span>{runName}</span>
									{doc.basics.english_name && (
										<small>{doc.basics.english_name}</small>
									)}
								</h1>
								{runHead && <div className="rp-hl">{runHead}</div>}
								{contacts.length > 0 && (
									<div className="rp-cn rp-mono">
										{contacts.map((c) => (
											<span key={c.key}>
												{c.href ? (
													<a
														href={c.href}
														target="_blank"
														rel="noopener noreferrer"
													>
														{c.text}
													</a>
												) : (
													c.text
												)}
											</span>
										))}
									</div>
								)}
								{personalList.length > 0 && (
									<div className="rp-pi">
										{personalList.map((kv) => (
											<span key={kv.id}>
												{kv.label ? `${kv.label} ${kv.value}` : kv.value}
											</span>
										))}
									</div>
								)}
							</div>
							{doc.basics.avatar_url && (
								<img
									className="rp-av"
									src={doc.basics.avatar_url}
									alt={`${runName}的头像`}
								/>
							)}
						</div>
						<div className="rp-rule">
							<i />
						</div>
					</div>
				)}

				{b.kind === "intent" && b.kv && (
					<div className="rp-itn">
						<dl className="rp-kv" style={{ margin: 0 }}>
							{b.kv.map((row) => (
								<div key={row.k} style={{ display: "contents" }}>
									<dt>{row.k}</dt>
									<dd>{row.v}</dd>
								</div>
							))}
						</dl>
					</div>
				)}

				{b.kind === "sum" && (
					<div className="rp-sm">
						<ResumeMarkdown content={doc.basics.summary_md} />
					</div>
				)}

				{isRow && (
					<div className="rp-row">
						<div className="rp-lab" data-part="lab">
							{b.lab ? (
								<>
									{b.no && <em>{b.no}</em>}
									{b.lab}
									{b.cont && <i>（续）</i>}
								</>
							) : null}
						</div>
						<div data-part="body">
							{b.org && (
								<div className="rp-org" data-part="org">
									<b>{b.org.name}</b>
									{b.org.cont && <span className="rp-ct">（续）</span>}
									{b.org.note && <span className="rp-on">{b.org.note}</span>}
									{b.org.span && <span className="rp-dt">{b.org.span}</span>}
								</div>
							)}

							{b.kind === "row-role" && b.role && (
								<div>
									<div className="rp-rh" data-part="rh">
										<h4>
											{b.role.title}
											{isFirst ? (
												b.role.dept && <small>{b.role.dept}</small>
											) : (
												<span className="rp-ct">（续）</span>
											)}
										</h4>
										{isFirst && b.role.date && (
											<span className="rp-dt">{b.role.date}</span>
										)}
									</div>
									{isFirst && b.role.meta && (
										<div className="rp-meta">{b.role.meta}</div>
									)}
									{isFirst && <TagList tags={b.role.tags} />}
									{isFirst && b.role.sum && (
										<div className="rp-sum1">
											{renderInlineSafeText(b.role.sum)}
										</div>
									)}
									<BulletList bullets={b.role.bullets} />
									{isFirst &&
										b.role.bullets.length === 0 &&
										b.role.descriptionMd?.trim() && (
											<div className="rp-md">
												<ResumeMarkdown content={b.role.descriptionMd} />
											</div>
										)}
								</div>
							)}

							{b.kind === "row-subp" && b.subp && (
								<>
									<div className="rp-subp">
										<div className="rp-ih" data-part="ih">
											<h4>
												{b.subp.title}
												{isFirst ? (
													b.subp.sub && <small>{b.subp.sub}</small>
												) : (
													<span className="rp-ct">（续）</span>
												)}
											</h4>
											{isFirst && b.subp.date && (
												<span className="rp-dt">{b.subp.date}</span>
											)}
										</div>
										<BulletList bullets={b.subp.bullets} />
									</div>
									{isLast && b.tagsAfter && b.tagsAfter.length > 0 && (
										<div data-part="tail">
											<TagList tags={b.tagsAfter} />
										</div>
									)}
								</>
							)}

							{b.kind === "row-item" &&
								b.item &&
								(() => {
									const itemLinks = isFirst
										? resolveItemLinks(b.item.links, b.item.url)
										: [];
									const inlineLink = itemLinks.length === 1 ? itemLinks[0] : null;
									return (
										<div>
											<div className="rp-ih" data-part="ih">
												<h4>
													{isFirst &&
													b.item.url &&
													isSafeResumeHref(b.item.url) ? (
														<a
															href={b.item.url}
															target="_blank"
															rel="noopener noreferrer"
														>
															{b.item.title}
														</a>
													) : (
														b.item.title
													)}
													{isFirst ? (
														b.item.sub && <small>{b.item.sub}</small>
													) : (
														<span className="rp-ct">（续）</span>
													)}
												</h4>
												{inlineLink && <LinkChip link={inlineLink} />}
												{isFirst && b.item.date && (
													<span className="rp-dt">{b.item.date}</span>
												)}
											</div>
											{isFirst && b.item.meta && (
												<div className="rp-meta">{b.item.meta}</div>
											)}
											{isFirst && b.item.metrics && (
												<div className="rp-mt">{b.item.metrics}</div>
											)}
											{itemLinks.length > 1 && (
												<TypedLinksRow links={itemLinks} />
											)}
											{isFirst && <TagList tags={b.item.tags} />}
											<BulletList bullets={b.item.bullets} />
											{isFirst &&
												b.item.bullets.length === 0 &&
												b.item.descriptionMd?.trim() && (
													<div className="rp-md">
														<ResumeMarkdown
															content={b.item.descriptionMd}
														/>
													</div>
												)}
										</div>
									);
								})()}

							{b.kind === "row-skills" &&
								b.skills &&
								(b.skillsProse ? (
									<ul className="rp-ul rp-sk-ul">
										{b.skills.map((sk, i) => (
											<li key={`${sk.g}-${i}`}>
												{sk.g && <span className="rp-bb">{sk.g}：</span>}
												<span>{renderInlineSafeText(sk.v)}</span>
											</li>
										))}
									</ul>
								) : (
									<dl className="rp-sk" style={{ margin: 0 }}>
										{b.skills.map((sk, i) => (
											<div
												key={`${sk.g}-${i}`}
												style={{ display: "contents" }}
											>
												<dt>{sk.g}</dt>
												<dd>{sk.v}</dd>
											</div>
										))}
									</dl>
								))}

							{b.kind === "row-list" && b.listRows && (
								<div className="rp-lst">
									{b.listRows.map((row, i) => (
										<div key={`${row.t}-${i}`} className="rp-r">
											<b>{row.t}</b>
											{row.s && <small>{row.s}</small>}
											{row.d && <span className="rp-dt">{row.d}</span>}
										</div>
									))}
								</div>
							)}
						</div>
					</div>
				)}
			</div>
		);
	};

	const tplCls = TEMPLATE_CLASS[resolvedTpl];

	return (
		<div
			ref={rootRef}
			className={`rp ${dir === "row" ? "" : "rp-col"} ${flat ? "" : "rp-sh"}`}
			style={rootStyle}
		>
			<div
				data-ref="1"
				aria-hidden="true"
				style={{
					position: "absolute",
					left: 0,
					top: 0,
					width: 1,
					height: 1000,
					visibility: "hidden",
					pointerEvents: "none",
				}}
			/>

			{Array.from({ length: renderPageCount }, (_, pageIdx) => {
				const rawMain = mainPages[pageIdx] ?? [];
				const pageMainBlocks = rawMain.map((slice, j) => {
					const orig = layout.blocks[slice.id];
					if (!orig) return null;
					const isFirstSlice = slice.isFirstSlice !== false;
					const isLastSlice = slice.isLastSlice !== false;
					const isSliced =
						slice.bulletStart !== undefined && slice.bulletEnd !== undefined;
					const needsPageTopCont = pageIdx > 0 && j === 0 && orig.kind.startsWith("row-");
					if (!isSliced && !needsPageTopCont) {
						return orig;
					}
					const cloned: PaperBlock = {
						...orig,
						sliceKey: isSliced ? `${orig.id}@${slice.bulletStart}` : orig.id,
						isFirstSlice,
						isLastSlice,
					};
					if (isSliced) {
						const start = slice.bulletStart ?? 0;
						const end = slice.bulletEnd ?? 0;
						if (orig.item) {
							cloned.item = {
								...orig.item,
								bullets: orig.item.bullets.slice(start, end),
							};
						} else if (orig.role) {
							cloned.role = {
								...orig.role,
								bullets: orig.role.bullets.slice(start, end),
							};
						} else if (orig.subp) {
							cloned.subp = {
								...orig.subp,
								bullets: orig.subp.bullets.slice(start, end),
							};
						}
					}
					if (!isFirstSlice) {
						cloned.lab = needsPageTopCont ? orig.secTitle : "";
						cloned.cont = needsPageTopCont;
						cloned.gap = "";
						if (orig.gid && orig.orgObj) {
							cloned.org = { ...orig.orgObj, cont: true };
						}
					} else if (needsPageTopCont) {
						if (!orig.sfirst) {
							cloned.lab = orig.secTitle;
							cloned.cont = true;
							cloned.gap = "";
						}
						if (orig.gid && !orig.org && orig.orgObj) {
							cloned.org = { ...orig.orgObj, cont: true };
						}
					}
					return cloned;
				});

				const pageSideBlocks = (sidePages[pageIdx] ?? [])
					.map((id) => layout.blocks[id])
					.filter((b): b is PaperBlock => Boolean(b));

				return (
					<section
						key={`page-${pageIdx + 1}`}
						className={`rp-pg ${tplCls}`}
						aria-label={`第 ${pageIdx + 1} 页`}
					>
						{!split && pageIdx > 0 && (
							<div className="rp-run">
								<span>
									<b>{runName}</b>
									{runHead ? ` · ${runHead}` : ""}
								</span>
								<span className="rp-mono">
									{pageIdx + 1} / {totalPages}
								</span>
							</div>
						)}

						<div className={`rp-cols ${split ? "rp-split" : ""}`}>
							{split && (
								<aside className="rp-side">
									{pageIdx > 0 && (
										<div className="rp-srun">
											<b>{runName}</b>
											{runHead && <span>{runHead}</span>}
										</div>
									)}
									{pageSideBlocks.map(renderSideBlock)}
								</aside>
							)}
							<div className="rp-main">
								{pageMainBlocks.map((b) => (b ? renderMainBlock(b) : null))}
							</div>
						</div>

						{showFooter && (
							<div className="rp-pf">
								<span>
									{runName}
									{runHead ? ` · ${runHead}` : ""}
								</span>
								{watermark.trim() && <span className="rp-wm">{watermark}</span>}
								<span>
									{pageIdx + 1} / {totalPages}
								</span>
							</div>
						)}
					</section>
				);
			})}
		</div>
	);
}

/** 兼容现有导入名称的导出别名 */
export const ResumeDocumentView = ResumePaper;
