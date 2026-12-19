/**
 * admin-announcements API 客户端
 */
import { apiDelete, apiGet, apiGetPaged, apiPatch, apiPost } from "@/shared/api/request";
import type { PagedResponse, PageQuery } from "@/shared/api/types";
import type {
	AnnouncementDTO,
	AnnouncementListQuery,
	AnnouncementStateCounts,
	CreateAnnouncementRequest,
	UpdateAnnouncementRequest,
} from "../model/types";

const BASE = "/admin/announcements";

/**
 * 获取公告列表（分页）
 *
 * GET /admin/announcements?state=&keyword=&page=&limit=
 */
export const listAnnouncements = async (
	query: AnnouncementListQuery & PageQuery,
): Promise<PagedResponse<AnnouncementDTO>> =>
	apiGetPaged<AnnouncementDTO>(BASE, {
		params: { ...query, keyword: query.keyword || undefined },
	});

/**
 * 各排期状态的公告数，范围随关键字收窄
 *
 * GET /admin/announcements/counts?keyword=
 */
export const countAnnouncements = async (keyword: string): Promise<AnnouncementStateCounts> =>
	apiGet<AnnouncementStateCounts>(`${BASE}/counts`, {
		params: { keyword: keyword || undefined },
	});

/**
 * 获取单个公告详情
 *
 * GET /admin/announcements/{id}
 */
export const getAnnouncement = async (id: number): Promise<AnnouncementDTO> =>
	apiGet<AnnouncementDTO>(`${BASE}/${id}`);

/**
 * 创建公告
 *
 * POST /admin/announcements
 */
export const createAnnouncement = async (
	body: CreateAnnouncementRequest,
): Promise<{ id: number }> => apiPost<{ id: number }>(BASE, body);

/**
 * 更新公告
 *
 * PATCH /admin/announcements/{id}
 */
export const updateAnnouncement = async (
	id: number,
	body: UpdateAnnouncementRequest,
): Promise<void> => apiPatch<void>(`${BASE}/${id}`, body);

/**
 * 删除公告
 *
 * DELETE /admin/announcements/{id}
 */
export const deleteAnnouncement = async (id: number): Promise<void> =>
	apiDelete<void>(`${BASE}/${id}`);
