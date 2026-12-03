/**
 * admin-posts 模块类型定义
 *
 * 后台文章管理的写操作请求体与查询参数。领域读模型 PostDetail 见 entities/post，
 * 此处 AdminPost 直接复用，保持后台引用名不变。
 */
import type { PostDetail } from "@entities/post/model/types";
import type { PageQuery } from "@shared/api/types";
import type { AvatarUser } from "@shared/lib/avatar-user";

/**
 * PostBatchAction - 批量操作类型
 *
 * 对接 POST /admin/posts/batch 的 action 字段。
 */
export type PostBatchAction =
	| "delete"
	| "hard_delete"
	| "publish"
	| "archive"
	| "restore"
	| "feature"
	| "unfeature";

/**
 * CreatePost - 创建文章请求体
 */
export interface CreatePost {
	/** 标题，必填 */
	title: string;
	/** slug，必填 */
	slug: string;
	/** Markdown 正文 */
	content_md?: string;
	/** 渲染后的 HTML 正文 */
	content_html?: string;
	/** 摘要 */
	excerpt?: string;
	/** 封面图 URL */
	cover_image?: string;
	/** SEO 标题 */
	seo_title?: string;
	/** SEO 描述 */
	seo_description?: string;
	/** 转载原文 URL；传 null 或空串切回原创，省略时更新保持原值 */
	canonical_url?: string | null;
	/** 标签名列表 */
	tags?: string[];
	/** 是否精选 */
	is_featured?: boolean;
	/** 是否在正文末尾显示作者签名 */
	show_signature?: boolean;
	/** 是否允许自由评论 */
	allow_comments?: boolean;
	/** 是否允许划线批注 */
	allow_annotations?: boolean;
}

/**
 * UpdatePost - 更新文章请求体
 *
 * 后端复用 createPostRequest 结构，字段与 CreatePost 一致。
 */
export type UpdatePost = CreatePost;

/** 只有定时状态携带未来的 RFC3339 发布时间。 */
export type UpdatePostStatus =
	| { status: "draft" | "published" | "archived" }
	| { status: "scheduled"; scheduled_at: string };

/**
 * SetFeatured - 切换精选标记请求体
 */
export interface SetFeatured {
	/** 是否精选 */
	is_featured: boolean;
}

/**
 * AdminPost - 后台文章详情
 *
 * 后端 GetByID 返回完整 PostDTO，字段与 PostDetail 一致，故直接复用。
 * 列表用 AdminPostListItem，勿混用。
 */
export type AdminPost = PostDetail;

/** 预检只传文件名与 YAML，不上传正文。 */
export interface MarkdownImportHeader {
	filename: string;
	front_matter: string;
}

interface MarkdownImportFields {
	title: string;
	slug?: string;
	tags?: string[];
	series?: string;
	canonical_url?: string;
}

/** 解析成功才有标题；封面可以是尚未解析的本地相对路径。 */
export type PreparedMarkdownFile = { ignored?: string[] } & (
	| (MarkdownImportFields & { cover?: string })
	| { error: string }
);

export interface MarkdownDraftInput extends MarkdownImportFields {
	content_md: string;
	/** 只提交已有 URL 或本批上传得到的地址。 */
	cover_image?: string;
}

/** 当前文章的本地图片报告，不含无需上传的远端或站内图片。 */
export interface ImportImageResult {
	source: string;
	status: "uploaded" | "missing" | "manual";
	detail: string;
}

/** 失败也保留已处理图片及未导入字段，方便用户修正文件。 */
export type MarkdownImportResult = { images: ImportImageResult[]; ignored: string[] } & (
	| { ok: true; id: string; title: string; inSeries: boolean }
	| { ok: false; error: string }
);

/**
 * PostVersionDTO - 文章历史版本
 */
export interface PostVersionDTO {
	id: string;
	post_id: string;
	title: string;
	content_md?: string;
	tags: string[];
	/** 编辑这一版的操作人 ID */
	editor_id: string;
	/** 编辑者信息（用户名+头像+显示名），后端按 editor_id 批量填充 */
	editor?: AvatarUser;
	summary: string;
	created_at: string;
}

/** 后台浏览事件分页按文章隔离。 */
export interface PostViewQuery extends PageQuery {
	postId: string;
}

/** 实际持久化的浏览事件，不包含推断的访问者资料。 */
export interface PostViewRecord {
	id: string;
	ip_address: string;
	user_agent: string;
	created_at: string;
}
