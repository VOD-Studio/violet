import { adminNavigationRootKey } from "@entities/admin-stats/api/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { FriendLinkListQuery, FriendLinkManualRequest } from "../model/types";
import * as api from "./client";
import { friendLinkKeys } from "./keys";

/** 按状态筛选,服务端分页 */
export const useFriendLinks = (query: FriendLinkListQuery = {}) =>
	useQuery({
		queryKey: friendLinkKeys.adminList(query),
		queryFn: () => api.listFriendLinks(query),
	});

/** 审核完成后同时刷新列表和侧栏待办。 */
const useInvalidateFriendLinks = () => {
	const qc = useQueryClient();
	return () => {
		qc.invalidateQueries({ queryKey: friendLinkKeys.adminLists() });
		void qc.invalidateQueries({ queryKey: adminNavigationRootKey });
	};
};

/**
 * 审核类 mutation hooks 的 mutationFn 一律在调用时传 id（mutate(id)），
 * 而不是 hook 创建时绑定——DataTable cell 回调按行触发，无法按行调 hook。
 */

/** pending/rejected → approved(rejected 为改判) */
export const useApproveFriendLink = () => {
	const invalidate = useInvalidateFriendLinks();
	return useMutation({
		mutationFn: (id: string) => api.approveFriendLink(id),
		onSuccess: () => {
			invalidate();
			toast.success("已批准");
		},
		onError: (e: Error) => toast.error(`批准失败：${e.message}`),
	});
};

/** pending → rejected */
export const useRejectFriendLink = () => {
	const invalidate = useInvalidateFriendLinks();
	return useMutation({
		mutationFn: (id: string) => api.rejectFriendLink(id),
		onSuccess: () => {
			invalidate();
			toast.success("已拒绝");
		},
		onError: (e: Error) => toast.error(`拒绝失败：${e.message}`),
	});
};

/** approved → disabled(下柜) */
export const useDisableFriendLink = () => {
	const invalidate = useInvalidateFriendLinks();
	return useMutation({
		mutationFn: (id: string) => api.disableFriendLink(id),
		onSuccess: () => {
			invalidate();
			toast.success("已下柜");
		},
		onError: (e: Error) => toast.error(`下柜失败：${e.message}`),
	});
};

/** disabled → approved */
export const useRestoreFriendLink = () => {
	const invalidate = useInvalidateFriendLinks();
	return useMutation({
		mutationFn: (id: string) => api.restoreFriendLink(id),
		onSuccess: () => {
			invalidate();
			toast.success("已恢复");
		},
		onError: (e: Error) => toast.error(`恢复失败：${e.message}`),
	});
};

/** 手动添加,直接 approved */
export const useCreateFriendLink = () => {
	const invalidate = useInvalidateFriendLinks();
	return useMutation({
		mutationFn: (body: FriendLinkManualRequest) => api.createFriendLink(body),
		onSuccess: () => {
			invalidate();
			toast.success("友链已添加");
		},
		onError: (e: Error) => toast.error(`添加失败：${e.message}`),
	});
};

/** 编辑字段/排序 */
export const useUpdateFriendLink = () => {
	const invalidate = useInvalidateFriendLinks();
	return useMutation({
		mutationFn: ({ id, body }: { id: string; body: FriendLinkManualRequest }) =>
			api.updateFriendLink(id, body),
		onSuccess: () => {
			invalidate();
			toast.success("友链已更新");
		},
		onError: (e: Error) => toast.error(`更新失败：${e.message}`),
	});
};

/** 物理删除 */
export const useDeleteFriendLink = () => {
	const invalidate = useInvalidateFriendLinks();
	return useMutation({
		mutationFn: (id: string) => api.deleteFriendLink(id),
		onSuccess: () => {
			invalidate();
			toast.success("友链已删除");
		},
		onError: (e: Error) => toast.error(`删除失败：${e.message}`),
	});
};

/** 全部检测：只安排刷新任务，结果写回各站快照后刷新列表可见 */
export const useProbeAllFriendLinks = () => {
	const invalidate = useInvalidateFriendLinks();
	return useMutation({
		mutationFn: () => api.probeAllFriendLinks(),
		onSuccess: ({ scheduled }) => {
			invalidate();
			toast.success(
				scheduled > 0
					? `已安排检测 ${scheduled} 个站点，每分钟检测 24 个，稍后刷新可以看到结果`
					: "还没有已收录的站点",
			);
		},
		onError: (e: Error) => toast.error(`安排检测失败：${e.message}`),
	});
};
