/**
 * tweets feature 模型定义
 *
 * 跨 feature 复用的读模型归 entities/tweet；本文件放 feature 私有的
 * 查询参数、请求体与领域边界常量。
 */

import type { CommentSort } from "@entities/comment/model/types";
import type { TweetImageRef } from "@entities/tweet/model/types";
import type { PictureInput } from "@shared/ui/rich-text-input/RichTextInput";

import { MAX_TWEET_WEIGHT, STANDARD_TWEET_WEIGHT } from "../lib/tweet-weight";

/** 标准短推文权重阈值（Twitter/X 标准 280） */
export { MAX_TWEET_WEIGHT, STANDARD_TWEET_WEIGHT };

/** 推文正文权重上限（对齐后端聚合根不变量 MaxWeightedLength = 25000） */
export const MAX_TWEET_LENGTH = MAX_TWEET_WEIGHT;

/** 单条推文图片数量上限（对齐后端聚合根不变量 images ≤4） */
export const MAX_TWEET_IMAGES = 4;

/**
 * TweetTimelineQuery - 时间线 / 用户主页游标分页查询参数
 *
 * feed 顶部持续插入新推文，cursor 分页避免 offset 重复 / 漏数据。
 * cursor 省略表示首页。
 */
export interface TweetTimelineQuery {
	/** 上一页返回的 next_cursor；首页省略 */
	cursor?: string;
	/** 每页条数，缺省由后端补（20） */
	limit?: number;
}

/** 发现侧栏由服务端统计，与已读时间线的筛选和页数无关。 */
export interface TweetSidebar {
	authors: {
		id: string;
		username: string;
		display_name: string;
		avatar_url: string;
		count: number;
	}[];
	topics: { tag: string; count: number }[];
	images: (TweetImageRef & { tweet_id: string; index: number })[];
}

/**
 * CreateTweetInput - 发推文请求体
 *
 * 对接后端 createTweetRequest { content, images }。
 * 文本与图片至少其一非空（后端聚合根兜底，前端先拦截）。
 */
export interface CreateTweetInput {
	/** 正文，≤500 rune；纯图推文可为空串 */
	content: string;
	/** 图片 URL 列表，≤4 张；纯文本推文可为空数组 */
	images: string[];
	/** 转发引用的推文 ID */
	quote_of?: string;
	external_preview_token?: string;
	/** X 转发必填；同一发布重试保留同一个 UUID。 */
	client_request_id?: string;
}

/** 评论正文长度上限（rune 计，对齐后端 MaxCommentBodyLen） */
export const MAX_TWEET_COMMENT_LENGTH = 500;

/** 顶层评论 / 回复每页条数（page/limit 分页） */
export const TWEET_COMMENT_PAGE_SIZE = 10;

/** TweetCommentPageQuery - 评论 / 回复列表分页查询参数（page/limit） */
export interface TweetCommentPageQuery {
	/** 页码，从 1 开始；首页省略 */
	page?: number;
	/** 每页条数，缺省由后端补（20） */
	limit?: number;
}

/** 顶层排序由后端执行；回复保持自己的时间正序契约。 */
export interface TweetCommentListQuery extends TweetCommentPageQuery {
	sort?: CommentSort;
}

/**
 * CreateTweetCommentInput - 评论 / 回复请求体
 *
 * 对接后端 createCommentRequest { body, parent_id, pictures }。
 * parent_id 省略为顶层评论；非空为回复（两层扁平：回复一律 depth=1）。
 * pictures 可选：上传后由 RichCommentInput 回调携带，后端做归属校验。
 */
export interface CreateTweetCommentInput {
	/** 正文（纯图评论可为空串），trim 后 ≤500 rune */
	body: string;
	/** 附图（可选，url/width/height/size，≤10 张）；无图省略 */
	pictures?: PictureInput[];
	/** 被回复的评论 id；空串 / 省略为顶层评论 */
	parent_id?: string;
}
