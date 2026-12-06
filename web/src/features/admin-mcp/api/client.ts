import { apiDelete, apiGetPaged, apiPatch, apiPost } from "@shared/api/request";
import type { PagedResponse, PageQuery } from "@shared/api/types";
import type { CreatePATRequest, PATDTO, UpdatePATRequest } from "../model/types";

const BASE = "/admin/api-tokens";

/** listPATs - 分页列出当前用户的 PAT（GET /admin/api-tokens?page=&limit=） */
export const listPATs = async (query: PageQuery): Promise<PagedResponse<PATDTO>> =>
	apiGetPaged<PATDTO>(BASE, { params: query });

export const createPAT = async (body: CreatePATRequest): Promise<PATDTO> =>
	apiPost<PATDTO>(BASE, body);

export const updatePAT = async (id: string, body: UpdatePATRequest): Promise<PATDTO> =>
	apiPatch<PATDTO>(`${BASE}/${id}`, body);

/**
 * 回显当前用户指定令牌的明文凭据。
 *
 * @remarks 走 POST 而非 GET 以受 CSRF 保护并避免明文响应被缓存。
 */
export const revealPAT = async (id: string): Promise<PATDTO> =>
	apiPost<PATDTO>(`${BASE}/${id}/token`);

export const deletePAT = async (id: string): Promise<null> => apiDelete<null>(`${BASE}/${id}`);
