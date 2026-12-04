/**
 * admin-comments 模块类型定义
 *
 * 领域读模型 Comment、AdminComment、CommentPicture、CommentStatus 见 entities/comment，
 * 此处转出供模块内部消费。后台评论管理的查询参数与批量请求体留在本模块。
 */

import type {
	AdminComment,
	Comment,
	CommentModerationHit,
	CommentPicture,
	CommentStatus,
} from "@entities/comment/model/types";
import type { CommentType } from "@features/comments/model/types";
import type { PageQuery } from "@shared/api/types";

/**
 * CommentListQuery - 评论列表查询参数
 *
 * type 字段控制 anchor 维度筛选（free/annotation/all），
 * 与前台 comments 模块共用 CommentType 字面量联合，API 语义全站统一。
 */
export interface CommentListQuery extends PageQuery {
	/** 状态筛选 */
	status?: CommentStatus;
	/** anchor 维度筛选（free/annotation/all）；后台默认 all（不传由后端兜底） */
	type?: CommentType;
}

// 领域读模型转出
// 复用前台 CommentType，避免重复定义
export type {
	AdminComment,
	Comment,
	CommentModerationHit,
	CommentPicture,
	CommentStatus,
	CommentType,
};

/** 后台评论按审核状态的聚合计数（可叠加 type 筛选）。 */
export interface CommentStatusCounts {
	all: number;
	pending: number;
	approved: number;
	spam: number;
	deleted: number;
}

/** 管理员在审核工作台直接回复评论的请求载荷。 */
export interface AdminReplyRequest {
	body: string;
	/** 为 true 时在服务端同一事务中同步将父评论置为 approved。 */
	approve_parent?: boolean;
}

/** 管理员直接回复接口返回结果。 */
export interface AdminReplyResult {
	reply: Comment;
	/** 本次操作是否同步将父评论状态更新为 approved。 */
	parent_approved: boolean;
}

/** 从评论审核工作台一键拉黑作者的请求载荷。 */
export interface BlacklistCommentAuthorRequest {
	kind: "ip_hash" | "email" | "email_domain";
	reason?: string;
}

/**
 * BatchUpdateCommentsRequest - 批量更新评论状态请求体
 */
export interface BatchUpdateCommentsRequest {
	/** 评论 ID 列表，1-100 条 */
	ids: string[];
	/** 目标状态 */
	status: CommentStatus;
}
