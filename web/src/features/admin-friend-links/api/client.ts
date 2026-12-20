import { apiDelete, apiGetPaged, apiPatch, apiPost } from "@/shared/api/request";
import type { PagedResponse } from "@/shared/api/types";
import type {
	FriendLinkAdminDTO,
	FriendLinkListQuery,
	FriendLinkManualRequest,
} from "../model/types";

const BASE = "/admin/friend-links";

/** 按状态筛选,服务端分页 */
export const listFriendLinks = async (
	query: FriendLinkListQuery = {},
): Promise<PagedResponse<FriendLinkAdminDTO>> =>
	apiGetPaged<FriendLinkAdminDTO>(BASE, { params: query });

/** 把全部已收录站点排进下一轮检测，返回安排的站点数 */
export const probeAllFriendLinks = async (): Promise<{ scheduled: number }> =>
	apiPost<{ scheduled: number }>(`${BASE}/probe`);

/** 手动添加,直接 approved */
export const createFriendLink = async (
	body: FriendLinkManualRequest,
): Promise<FriendLinkAdminDTO> => apiPost<FriendLinkAdminDTO>(BASE, body);

/** 编辑字段/排序 */
export const updateFriendLink = async (
	id: string,
	body: FriendLinkManualRequest,
): Promise<FriendLinkAdminDTO> => apiPatch<FriendLinkAdminDTO>(`${BASE}/${id}`, body);

/** pending/rejected → approved(rejected 为改判) */
export const approveFriendLink = async (id: string): Promise<void> =>
	apiPost<void>(`${BASE}/${id}/approve`);

/** pending → rejected */
export const rejectFriendLink = async (id: string): Promise<void> =>
	apiPost<void>(`${BASE}/${id}/reject`);

/** approved → disabled(下柜) */
export const disableFriendLink = async (id: string): Promise<void> =>
	apiPost<void>(`${BASE}/${id}/disable`);

/** disabled → approved */
export const restoreFriendLink = async (id: string): Promise<void> =>
	apiPost<void>(`${BASE}/${id}/restore`);

/** 物理删除 */
export const deleteFriendLink = async (id: string): Promise<void> =>
	apiDelete<void>(`${BASE}/${id}`);
