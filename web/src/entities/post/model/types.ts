/**
 * Post 与 PostDetail - 文章领域实体
 *
 * 前台展示与后台管理共享的读模型，跨 feature 复用故归 entities 层，
 * 放置惯例对齐 entities/user。
 */

import type { AvatarUser } from "@shared/lib/avatar-user";

/** 依据文章 canonical URL 区分原创与转载。 */
export type PostSource = "original" | "repost";

/** 文章所属系列的摘要与全书连续章序。 */
export interface PostSeriesRef {
	id: string;
	slug: string;
	title: string;
	/** 1 起连续章序；回收站文章不在系列目录中时省略。 */
	chapter_no?: number;
}

/** 公开文章、系列候选与归档共用的筛选条件。 */
export interface PostBrowseFilter {
	/** 单个标签 slug，不是展示名称。 */
	tag?: string;
	/** 省略时包含全部来源。 */
	source?: PostSource;
}

/**
 * Post - 文章摘要，首页列表用
 *
 * 对接后端 GET /api/v1/posts 返回字段，post 模块的 list DTO。
 */
export interface Post {
	/** 文章 ID */
	id: string;
	/** slug，用于 URL */
	slug: string;
	/** 标题 */
	title: string;
	/** 摘要 */
	excerpt: string;
	/** 封面图 URL */
	cover_image: string;
	/** 浏览量 */
	view_count: number;
	/** 已通过评论数（含自由评论与批注） */
	comment_count?: number;
	/** 发布时间，RFC3339 */
	published_at: string;
	/** 最近更新时间，RFC3339 */
	updated_at?: string;
	/** 所属系列与章序；未归属系列时省略 */
	series?: PostSeriesRef;
	/** 标签名列表 */
	tags: string[];
	/** 是否精选 */
	is_featured: boolean;
	/** 按正文字数估算的阅读时长，分钟，至少 1 */
	reading_minutes: number;
	/** 转载源 URL；省略或空串表示原创。 */
	canonical_url?: string;
	/** 作者信息，后端按 author_id join 填充，缺失时省略 */
	author?: AvatarUser;
	/** 协同者列表（编辑过但非所有者），按首次编辑时间排序，后端从版本历史衍生，缺失时省略 */
	collaborators?: AvatarUser[];
}

/**
 * PostDetail - 文章详情，按 slug 或后台 ID 获取
 *
 * 对接后端 GET /posts/{slug} 与 GET /admin/posts/{id} 返回的 PostDTO，
 * 字段比列表摘要 Post 多出正文、SEO、状态、时间戳等。
 */
export interface PostDetail {
	/** 文章 ID */
	id: string;
	/** 标题 */
	title: string;
	/** slug，用于 URL */
	slug: string;
	/** Markdown 正文 */
	content_md: string;
	/** 渲染后的 HTML 正文 */
	content_html: string;
	/** 摘要 */
	excerpt: string;
	/** 封面图 URL */
	cover_image: string;
	/** 状态，draft / scheduled / published / archived */
	status: string;
	/** 仅定时文章返回；RFC3339 绝对时间。 */
	scheduled_at?: string;
	/** 作者 ID */
	author_id: string;
	/** 文章所有者（Owner），后端按 author_id join 填充，头像组第一位，缺失时省略 */
	author?: AvatarUser;
	/** 协同者列表（编辑过但非所有者），按首次编辑时间排序，后端从版本历史衍生，缺失时省略 */
	collaborators?: AvatarUser[];
	/** 浏览量 */
	view_count: number;
	/** 按正文字数估算的阅读时长，分钟，至少 1 */
	reading_minutes: number;
	/** 是否精选 */
	is_featured: boolean;
	/** 是否在正文末尾显示作者签名 */
	show_signature: boolean;
	/** 是否允许自由评论（受站点评论总开关约束） */
	allow_comments: boolean;
	/** 是否允许划线批注（受站点评论总开关约束） */
	allow_annotations: boolean;
	/** 所属系列及章序；未归属系列时省略 */
	series?: PostSeriesRef;
	/** SEO 标题 */
	seo_title: string;
	/** SEO 描述 */
	seo_description: string;
	/**
	 * 转载源 canonical URL（对齐 Google rel=canonical 术语）。
	 * 空 = 原创；非空 = 转载/分发（指向源文章）。后端 posts.canonical_url。
	 */
	canonical_url?: string;
	/** 发布时间，RFC3339，草稿可能为空 */
	published_at?: string;
	/** 发布后最近一次编辑的版本快照时间，RFC3339；缺省 = 发布后未编辑过 */
	edited_at?: string;
	/** 发布后的版本快照数；缺省 = 发布后未编辑过 */
	edited_version_count?: number;
	/** 标签名列表 */
	tags: string[];
	/** 创建时间，RFC3339 */
	created_at: string;
	/** 更新时间，RFC3339 */
	updated_at: string;
}
