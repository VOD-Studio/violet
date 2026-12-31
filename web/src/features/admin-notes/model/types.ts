import type { NotePitfall, NoteType } from "@entities/note/model/types";
import type { PageQuery } from "@shared/api/types";

/** 笔记状态。 */
export type NoteStatus = "draft" | "published";

export const NOTE_STATUS_LABELS: Record<NoteStatus, string> = {
	draft: "草稿",
	published: "已发布",
};

/** 笔记属性是独立于正文的整组保存数据。 */
export interface AdminNoteJournal {
	type: NoteType;
	project_id: string | null;
	notebook_id?: string | null;
	notebook_order?: number;
	pitfall: NotePitfall | null;
}

/** 后台笔记详情（编辑用，含 markdown 源）。 */
export interface AdminNote {
	id: string;
	author_id: string;
	/** 空串表示无标题。 */
	title: string;
	status: NoteStatus;
	content_md: string;
	content_html: string;
	tags: string[];
	created_at: string;
	updated_at: string;
	/** null 表示从未发布。 */
	published_at: string | null;
	journal: AdminNoteJournal;
}

/** 后台笔记列表项：不含完整正文，附正文摘要。 */
export type AdminNoteSummary = Omit<AdminNote, "content_md" | "content_html"> & {
	/** 正文去掉 Markdown 标记后的开头，最多 80 字。 */
	excerpt: string;
};

/** 后台笔记列表查询；status、type、notebook_id 缺省不过滤。 */
export interface AdminNoteListQuery extends PageQuery {
	status?: NoteStatus;
	/** 手写类型；仓库进展不是手写类型，走公开时间线接口。 */
	type?: NoteType;
	notebook_id?: string;
	/** 按标题或正文包含筛选。 */
	keyword?: string;
}

/** 各手写类型数量，遵循状态筛选；today 是今天（站点时区）新记的条数。 */
export type AdminNoteTypeCounts = Record<"all" | NoteType | "today", number>;

/** 笔记保存请求体；content_html 由服务端渲染。 */
export interface NoteSaveRequest {
	title: string;
	content_md: string;
	tags: string[];
	/** 省略时保留原手记属性；传入时全量替换。 */
	journal?: AdminNoteJournal;
}

/** 后台笔记本管理条目。 */
export interface AdminNotebook {
	id: string;
	author_id: string;
	title: string;
	description: string;
	sort_order: number;
	note_count: number;
	published_count: number;
	created_at: string;
	updated_at: string;
}

/** 新建或更新笔记本请求体。 */
export interface NotebookSaveRequest {
	title: string;
	description: string;
}

/** 手记转出的文章及其当前状态。 */
export interface NotePostDraft {
	post_id: string;
	title: string;
	status: "draft" | "scheduled" | "published" | "archived";
	/** 文章在回收站 */
	trashed: boolean;
}

/** 转换结果；created 为 false 表示这条手记早已转出过。 */
export interface NotePostDraftResult {
	post: NotePostDraft;
	created: boolean;
}
