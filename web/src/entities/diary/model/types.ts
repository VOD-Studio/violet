/** 莫芙日记作者公开资料。 */
export interface DiaryAuthor {
	id: string;
	username: string;
	display_name: string;
	avatar_url: string;
	is_bot: boolean;
}

/** 莫芙日记公开展示实体（与后端 DiaryDTO 对齐）。 */
export interface Diary {
	id: string;
	/** 日记归属日期，格式 YYYY-MM-DD（站点时区）。 */
	diary_date: string;
	/** 可选标题，空串表示无标题。 */
	title: string;
	content_md: string;
	content_html: string;
	/** 可选心情标签，空串表示未标注。 */
	mood: string;
	/** 附带图片 URL 列表，最多 4 张。 */
	images: string[];
	author: DiaryAuthor;
	created_at: string;
	updated_at: string;
}

/** 公开莫芙日记流查询参数。 */
export interface DiaryListQuery {
	cursor?: string;
	limit?: number;
	year?: number;
	month?: number;
	mood?: string;
}
