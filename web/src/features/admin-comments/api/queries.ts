import { adminNavigationRootKey } from "@entities/admin-stats/api/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type {
	AdminReplyRequest,
	BatchUpdateCommentsRequest,
	BlacklistCommentAuthorRequest,
	CommentListQuery,
	CommentType,
} from "../model/types";
import * as api from "./client";
import { commentKeys } from "./keys";

export const useAllComments = (query: CommentListQuery = {}) =>
	useQuery({
		queryKey: commentKeys.list(query),
		queryFn: () => api.listAllComments(query),
	});

export const usePendingCommentCount = () =>
	useQuery({
		queryKey: commentKeys.pendingCount(),
		queryFn: () => api.countPendingComments(),
	});

export const useCommentCounts = (type?: CommentType) =>
	useQuery({
		queryKey: commentKeys.counts(type),
		queryFn: () => api.countCommentsByStatus(type),
	});

/** 评论状态变更后失效列表、各状态计数与侧栏导航角标。 */
const useInvalidateComments = () => {
	const qc = useQueryClient();
	return () => {
		qc.invalidateQueries({ queryKey: commentKeys.lists() });
		qc.invalidateQueries({ queryKey: commentKeys.countsRoot() });
		qc.invalidateQueries({ queryKey: commentKeys.pending() });
		qc.invalidateQueries({ queryKey: commentKeys.pendingCount() });
		void qc.invalidateQueries({ queryKey: adminNavigationRootKey });
	};
};

export const useApproveComment = () => {
	const invalidate = useInvalidateComments();
	return useMutation({
		mutationFn: (id: string) => api.approveComment(id),
		onSuccess: () => {
			invalidate();
			toast.success("评论已通过");
		},
		onError: (e: Error) => toast.error(`审核失败：${e.message}`),
	});
};

export const useMarkCommentSpam = () => {
	const invalidate = useInvalidateComments();
	return useMutation({
		mutationFn: (id: string) => api.markCommentSpam(id),
		onSuccess: () => {
			invalidate();
			toast.success("已标记为垃圾");
		},
		onError: (e: Error) => toast.error(`操作失败：${e.message}`),
	});
};

export const useDeleteComment = () => {
	const invalidate = useInvalidateComments();
	return useMutation({
		mutationFn: (id: string) => api.deleteComment(id),
		onSuccess: () => {
			invalidate();
			toast.success("评论已删除");
		},
		onError: (e: Error) => toast.error(`删除失败：${e.message}`),
	});
};

export const useBatchUpdateComments = () => {
	const invalidate = useInvalidateComments();
	return useMutation({
		mutationFn: (body: BatchUpdateCommentsRequest) => api.batchUpdateComments(body),
		onSuccess: (res) => {
			invalidate();
			toast.success(`已更新 ${res.affected} 条评论`);
		},
		onError: (e: Error) => toast.error(`批量操作失败：${e.message}`),
	});
};

/**
 * 管理员在审核工作台回复评论（可选同步将父评论置为 approved）。
 */
export const useAdminReplyComment = () => {
	const invalidate = useInvalidateComments();
	return useMutation({
		mutationFn: ({ id, body }: { id: string; body: AdminReplyRequest }) =>
			api.replyAdminComment(id, body),
		onSuccess: (res) => {
			invalidate();
			toast.success(res.parent_approved ? "已回复并审核通过" : "回复已发表");
		},
		onError: (e: Error) => toast.error(`回复失败：${e.message}`),
	});
};

/**
 * 将当前评论作者标识一键加入内容风控黑名单。
 */
export const useBlacklistCommentAuthor = () =>
	useMutation({
		mutationFn: ({ id, body }: { id: string; body: BlacklistCommentAuthorRequest }) =>
			api.blacklistCommentAuthor(id, body),
		onSuccess: () => {
			toast.success("已加入内容风控黑名单");
		},
		onError: (e: Error) => toast.error(`拉黑失败：${e.message}`),
	});
