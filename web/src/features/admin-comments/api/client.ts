import { apiDelete, apiGet, apiGetPaged, apiPatch, apiPost } from "@/shared/api/request";
import type { PagedResponse } from "@/shared/api/types";
import type {
	AdminComment,
	AdminReplyRequest,
	AdminReplyResult,
	BatchUpdateCommentsRequest,
	BlacklistCommentAuthorRequest,
	Comment,
	CommentListQuery,
	CommentStatusCounts,
	CommentType,
} from "../model/types";

const BASE = "/admin/comments";

export const listPendingComments = async (
	query: { page?: number; limit?: number } = {},
): Promise<PagedResponse<Comment>> => apiGetPaged<Comment>(`${BASE}/pending`, { params: query });

export const countPendingComments = async (): Promise<{ count: number }> =>
	apiGet<{ count: number }>(`${BASE}/pending/count`);

export const countCommentsByStatus = async (type?: CommentType): Promise<CommentStatusCounts> =>
	apiGet<CommentStatusCounts>(`${BASE}/counts`, { params: type ? { type } : undefined });

export const listAllComments = async (
	query: CommentListQuery = {},
): Promise<PagedResponse<AdminComment>> => apiGetPaged<AdminComment>(BASE, { params: query });

export const getCommentDetail = async (id: string): Promise<AdminComment> =>
	apiGet<AdminComment>(`${BASE}/${id}`);

export const batchUpdateComments = async (
	body: BatchUpdateCommentsRequest,
): Promise<{ affected: number }> => apiPatch<{ affected: number }>(`${BASE}/batch-status`, body);

/**
 * 以当前登录审核员实名发表直接通过的回复；approve_parent=true 时在服务端事务内同步通过父评论。
 */
export const replyAdminComment = async (
	id: string,
	body: AdminReplyRequest,
): Promise<AdminReplyResult> =>
	apiPost<AdminReplyResult>(`${BASE}/${encodeURIComponent(id)}/reply`, body);

/**
 * 将评论作者的 IP 哈希、邮箱或邮箱域名一键加入内容风控黑名单。
 */
export const blacklistCommentAuthor = async (
	id: string,
	body: BlacklistCommentAuthorRequest,
): Promise<void> => apiPost<void>(`${BASE}/${encodeURIComponent(id)}/blacklist`, body);

export const approveComment = async (id: string): Promise<void> =>
	apiPatch<void>(`/comments/${id}/approve`);

export const markCommentSpam = async (id: string): Promise<void> =>
	apiPatch<void>(`/comments/${id}/spam`);

export const deleteComment = async (id: string): Promise<void> =>
	apiDelete<void>(`/comments/${id}`);
