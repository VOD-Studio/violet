/**
 * admin-announcements TanStack Query Hooks
 */

import type { PageQuery } from "@shared/api/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type {
	AnnouncementListQuery,
	CreateAnnouncementRequest,
	UpdateAnnouncementRequest,
} from "../model/types";
import * as api from "./client";
import { announcementKeys } from "./keys";

/**
 * useAdminAnnouncements - 查询公告列表（分页）
 */
/** 排期按时间自动开始、结束；页面一直开着时按这个间隔重新读取，状态跨过边界后能跟上。 */
export const SCHEDULE_REFRESH_MS = 60_000;

export const useAdminAnnouncements = (
	query: AnnouncementListQuery & PageQuery,
	options: { refetchInterval?: number } = {},
) =>
	useQuery({
		queryKey: announcementKeys.list(query),
		queryFn: () => api.listAnnouncements(query),
		refetchInterval: options.refetchInterval,
		meta: { sessionScoped: true },
	});

/**
 * 排期状态计数，供页签展示。
 */
export const useAdminAnnouncementCounts = (keyword = "") =>
	useQuery({
		queryKey: announcementKeys.counts(keyword),
		queryFn: () => api.countAnnouncements(keyword),
		refetchInterval: SCHEDULE_REFRESH_MS,
		meta: { sessionScoped: true },
	});

/**
 * useCreateAnnouncement - 创建公告 mutation
 */
export const useCreateAnnouncement = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: CreateAnnouncementRequest) => api.createAnnouncement(body),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: announcementKeys.lists() });
			toast.success("公告创建成功");
		},
		onError: (e: Error) => toast.error(`创建公告失败：${e.message}`),
	});
};

/**
 * useUpdateAnnouncement - 更新公告 mutation
 */
export const useUpdateAnnouncement = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id, body }: { id: number; body: UpdateAnnouncementRequest }) =>
			api.updateAnnouncement(id, body),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: announcementKeys.lists() });
			toast.success("公告更新成功");
		},
		onError: (e: Error) => toast.error(`更新公告失败：${e.message}`),
	});
};

/**
 * useDeleteAnnouncement - 删除公告 mutation
 */
export const useDeleteAnnouncement = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (id: number) => api.deleteAnnouncement(id),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: announcementKeys.lists() });
			toast.success("公告删除成功");
		},
		onError: (e: Error) => toast.error(`删除公告失败：${e.message}`),
	});
};
