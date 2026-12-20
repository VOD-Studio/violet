/**
 * Tweet 系列 - 推文领域读模型
 *
 * 对接后端 application/tweet TweetDTO（GET /api/v1/tweets 等），
 * 跨 feature 复用（全局时间线 / 详情页 / 用户主页）故归 entities 层，
 * 放置惯例对齐 entities/post、entities/comment。
 *
 * 字段 snake_case 与后端 json tag 一一对应，避免映射层。
 */

import type { LinkPreviewCard } from "@entities/link-preview/model/types";

/**
 * TweetAuthor - 推文作者资料卡
 *
 * 对应后端 application/tweet AuthorDTO（toDTOs 按 authorID 批量 join users 填充）。
 */
export interface TweetAuthor {
	/** 作者用户 ID */
	id: string;
	/** 用户名 */
	username: string;
	/** 头像 URL，可能为空（渲染层经 avatarUrl 走首字母兜底） */
	avatar_url: string;
	/** 第三方登录方式（头像右下角角标）："github" | "google"；密码注册省略 */
	provider?: "github" | "google";
	/** 第三方主页 URL；仅 GitHub 有（角标可点击跳转），Google 省略 */
	profile_url?: string;
	/** 自动化 Bot 虚拟用户；缺省=人类账号 */
	is_bot?: boolean;
}

/**
 * TweetImageRef - 推文图片引用
 *
 * 对应后端 application/tweet TweetImageDTO：发布时快照的访问 URL 与尺寸。
 */
export interface TweetImageRef {
	/** 图片访问 URL（/uploads/...） */
	url: string;
	/** 宽（px）；null=历史数据缺尺寸，展示层退方格 */
	width: number | null;
	/** 高（px）；null=历史数据缺尺寸，展示层退方格 */
	height: number | null;
}

/**
 * QuotedTweet - 被引用的推文读模型
 *
 * 对应后端 application/tweet QuotedTweetDTO。
 */
export interface QuotedTweet {
	/** 推文 ID */
	id: string;
	/** 作者资料卡 */
	author: TweetAuthor;
	/** 正文 */
	content: string;
	/** 图片引用（≤4 张）；纯文本推文为空数组 */
	images: TweetImageRef[];
	/** 表情映射表。key 为 [name]（含方括号），渲染时查表替换为 img。对应后端 QuotedTweetDTO.emote。 */
	emote?: Record<string, TweetCommentEmoteRef>;
	/** 引用计数 */
	quote_count: number;
	/** 下一层引用 ID；只用于摘要提示，不展开更深层正文，目标删除后仍保留。 */
	quote_of?: string;
	/** 创建时间，RFC3339 字符串 */
	created_at: string;
	external_tweet?: ExternalTweet | null;
	/** 正文 URL 逐个对应的链接卡片；后端保证为数组，边界处 ?? [] */
	link_cards: LinkPreviewCard[];
}

/**
 * Tweet - 推文读模型
 *
 * 对应后端 application/tweet/service.go 的 TweetDTO。
 */
export interface Tweet {
	/** 推文 ID */
	id: string;
	/** 作者资料卡 */
	author: TweetAuthor;
	/** 本站正文，≤500 rune；纯图或纯 X 转发时为空串。 */
	content: string;
	/** 图片引用（≤4 张，带发布时快照的尺寸）；纯文本推文为空数组 */
	images: TweetImageRef[];
	/** 表情映射表。key 为 [name]（含方括号），渲染时查表替换为 img。对应后端 TweetDTO.emote。 */
	emote?: Record<string, TweetCommentEmoteRef>;
	/** 赞数（冗余计数，列表页性能用；点赞数据源见 tweet_likes） */
	like_count: number;
	/** 当前登录用户是否已点赞 */
	is_liked: boolean;
	comment_count: number;
	/** 引用计数 */
	quote_count: number;
	view_count: number;
	/** 转发引用的推文 ID */
	quote_of?: string;
	/** 被引用的推文（如果存在且未被删除） */
	quoted_tweet?: QuotedTweet;
	/** 创建时间，RFC3339 字符串 */
	created_at: string;
	external_tweet?: ExternalTweet | null;
	/** 正文 URL 逐个对应的链接卡片；后端保证为数组，边界处 ?? [] */
	link_cards: LinkPreviewCard[];
	/** 全站置顶（同时最多一条）。 */
	pinned?: boolean;
	/** 已隐藏：只有作者本人和管理员会读到。 */
	hidden?: boolean;
	/** 被引用的推文已隐藏，引用处显示「内容不可见」。 */
	quoted_hidden?: boolean;
}

export type TweetTimelineSort = "latest" | "hot" | "images";

/** 共享的 X 原文；不可用时不携带旧正文或媒体。 */
export interface ExternalTweet {
	id: string;
	/** X ID 为十进制字符串，不转换为 Number。 */
	source_id: string;
	canonical_url: string;
	snapshot_version: string;
	/** unavailable 仅表示暂不可用，不是确定删除。 */
	availability: "available" | "unavailable" | "deleted" | "private";
	snapshot?: ExternalTweetSnapshot | null;
	/** 最多展示一层；更深层仅保留 snapshot.quote_url。 */
	quoted_tweet?: ExternalTweet | null;
}

/** 服务端规范化并保存的外部正文与本站媒体。 */
export interface ExternalTweetSnapshot {
	author: {
		id: string;
		name: string;
		handle: string;
		url: string;
		avatar_url: string;
		verified?: boolean | null;
	};
	text: string;
	/** 不使用本站表情替换或话题解析。 */
	segments: ExternalTweetSegment[] | null;
	published_at: string;
	completeness: "complete" | "partial" | "unknown";
	media: ExternalTweetMedia[] | null;
	warnings: string[] | null;
	quote_url?: string;
}

/** UTF-16 facets 已在服务端转换为有序纯文本片段。 */
export interface ExternalTweetSegment {
	kind: "text" | "link" | "mention" | "hashtag";
	text: string;
	url?: string;
}

/** 外部媒体已落盘；视频和 GIF 的 url 仅指向本站封面，有 video_url 时经本站代理播放。 */
export interface ExternalTweetMedia {
	kind: "photo" | "video" | "animated_gif";
	url: string;
	/** X 的 mp4 播放源，浏览器不能直连（站外 Referer 返回 403）；缺失时只展示封面。 */
	video_url?: string;
	thumbnail_url: string;
	width: number;
	height: number;
	alt: string;
	file_id: string;
}

/** TweetEmoteRef - 推文表情映射值别名 */
export type TweetEmoteRef = TweetCommentEmoteRef;

/**
 * TweetCommentPicture - 推文评论附图
 *
 * 对应后端 domain/tweet/comment.go 的 Picture（与文章评论 CommentPicture 同构）。
 */
export interface TweetCommentPicture {
	/** 图片 URL */
	url: string;
	/** 图片宽度，像素 */
	width: number;
	/** 图片高度，像素 */
	height: number;
	/** 图片字节数 */
	size: number;
}

/**
 * TweetCommentEmoteRef - 推文评论表情映射值（emote map 的 value）
 *
 * 对应后端 application/tweet/service.go 的 EmojiRef。
 */
export interface TweetCommentEmoteRef {
	/** 静态图片 URL */
	url: string;
	/** 动图 URL，可选 */
	gif_url?: string;
	/** 表情尺寸：1=小 2=大，缺省按小渲染 */
	size?: number;
}

/**
 * TweetComment - 推文评论读模型
 *
 * 对应后端 application/tweet CommentDTO（GET /tweets/{id}/comments 等）。
 * 两层扁平楼中楼：depth=0 顶层评论，depth=1 回复（回复不再深嵌套）。
 * 与 comment 域楼中楼同构但更简单：登录可发、即发即出、物理删除。
 * 支持表情（emote 映射表，渲染 [name] 占位符）与附图（pictures）。
 */
export interface TweetComment {
	/** 评论 ID */
	id: string;
	/** 所属推文 ID */
	tweet_id: string;
	/** 作者资料卡（复用 TweetAuthor：推文与评论作者同构） */
	author: TweetAuthor;
	/** 正文，≤500 rune，支持 [name] 表情占位符 */
	body: string;
	/** 附图列表，无图为空数组 */
	pictures: TweetCommentPicture[];
	/** 表情映射表。key 为 [name]（含方括号），渲染时查表替换为 img。
	 *  body 中没有 [name] 时省略。对应后端 CommentDTO.emote。 */
	emote?: Record<string, TweetCommentEmoteRef>;
	/** 被回复的评论 id；顶层评论省略（后端 omitempty） */
	parent_id?: string;
	/** 展示层级：0=顶层评论，1=回复 */
	depth: number;
	/** 该评论的回复数（顶层评论列表批量统计；回复恒 0） */
	replies_count: number;
	/** 创建时间，RFC3339 字符串 */
	created_at: string;
}
