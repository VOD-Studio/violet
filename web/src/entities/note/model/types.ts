/** 全部可落库的笔记形态类型（含旧版 unclassified/idea/excerpt 兼容）。 */
export const NOTE_TYPES = ["quick", "topic", "pitfall", "unclassified", "idea", "excerpt"] as const;

/** 推荐的新建与公开筛选主形态：随记、主题笔记、踩坑。 */
export const PRIMARY_NOTE_TYPES = ["quick", "topic", "pitfall"] as const;

export type NoteType = (typeof NOTE_TYPES)[number];
export type PrimaryNoteType = (typeof PRIMARY_NOTE_TYPES)[number];

export const NOTE_TYPE_LABELS: Record<NoteType, string> = {
	quick: "随记",
	topic: "主题笔记",
	pitfall: "踩坑",
	unclassified: "未分类",
	idea: "想法",
	excerpt: "摘录",
};

/** 判定笔记类型在公开阅读流中是否归属「随记」形态（含历史未分类、想法、摘录）。 */
export function isQuickLikeNoteType(type: NoteType): boolean {
	return type === "quick" || type === "unclassified" || type === "idea" || type === "excerpt";
}

/** 笔记关联的公开项目摘要。 */
export interface NoteProject {
	id: string;
	title: string;
}

/** 笔记所属轻量笔记本摘要。 */
export interface NoteNotebook {
	id: string;
	title: string;
}

/** 踩坑信息；空字符串表示该段尚未填写。 */
export interface NotePitfall {
	symptom: string;
	cause: string;
	remedy: string;
	resolved: boolean;
	code: string;
}

/** 公开笔记投影。 */
export interface PublicNote {
	id: string;
	/** 空串表示无标题，展示层以正文截断兜底。 */
	title: string;
	content_html: string;
	tags: string[];
	published_at: string;
	/** 最近更新时间，主题笔记用于展示「更新于」。 */
	updated_at?: string;
	/** 正文 H2/H3 小节数，主题笔记用于展示「N 节」。 */
	section_count?: number;
	type: NoteType;
	/** 未关联项目（或已解除关联）时为 null。 */
	project: NoteProject | null;
	/** 所属笔记本摘要；未归入笔记本时为 null。 */
	notebook?: NoteNotebook | null;
	/** 在笔记本中的阅读排序值（升序）。 */
	notebook_order?: number;
	/** 非踩坑手记为 null。 */
	pitfall: NotePitfall | null;
}

/** 公开侧栏展示的笔记本目录项。 */
export interface PublicNotebookItem {
	id: string;
	title: string;
	description: string;
	note_count: number;
}

/** 公开侧栏展示的标签及已发布笔记数。 */
export interface PublicTagCount {
	name: string;
	slug: string;
	count: number;
}

/** 公开笔记页左侧筛选侧栏统计与目录。 */
export interface NoteSidebarSummary {
	counts: {
		all: number;
		quick: number;
		topic: number;
		pitfall: number;
	};
	notebooks: PublicNotebookItem[];
	tags: PublicTagCount[];
}

/** 公开笔记本概览页（元数据 + 按阅读顺序排列的已发布笔记）。 */
export interface PublicNotebookDetail {
	id: string;
	title: string;
	description: string;
	note_count: number;
	notes: PublicNote[];
}

/** 公开笔记游标分页参数。 */
export interface PublicNoteListQuery {
	cursor?: string;
	limit?: number;
	/** 关键词筛选（标题或正文）。 */
	q?: string;
	/** 标签 slug 筛选。 */
	tag?: string;
	type?: NoteType;
	notebook_id?: string;
	project_id?: string;
}
