import { httpClient } from "@/shared/api/http";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "@/shared/api/request";
import type {
	BlacklistEntry,
	BlacklistFilterParams,
	CreateBlacklistRequest,
	CreateTermRequest,
	ImportTermsRequest,
	ImportTermsResult,
	ModerationDecision,
	ModerationScene,
	ModerationTerm,
	ScenePolicyView,
	TermFilterParams,
	TestEvaluateRequest,
	UpdateBlacklistRequest,
	UpdateScenePolicyRequest,
	UpdateTermRequest,
} from "../model/types";

const BASE = "/admin/moderation";

export const listModerationPolicies = async (): Promise<ScenePolicyView[]> =>
	apiGet<ScenePolicyView[]>(`${BASE}/policies`);

export const updateModerationPolicy = async (
	scene: ModerationScene,
	payload: UpdateScenePolicyRequest,
): Promise<ScenePolicyView> =>
	apiPut<ScenePolicyView>(`${BASE}/policies/${encodeURIComponent(scene)}`, payload);

export const listModerationTerms = async (
	filter: TermFilterParams = {},
): Promise<ModerationTerm[]> => {
	const params = new URLSearchParams();
	if (filter.kind) params.set("kind", filter.kind);
	if (filter.category) params.set("category", filter.category);
	if (filter.source) params.set("source", filter.source);
	if (filter.q?.trim()) params.set("q", filter.q.trim());
	const qs = params.toString();
	return apiGet<ModerationTerm[]>(`${BASE}/terms${qs ? `?${qs}` : ""}`);
};

export const createModerationTerm = async (payload: CreateTermRequest): Promise<ModerationTerm> =>
	apiPost<ModerationTerm>(`${BASE}/terms`, payload);

export const updateModerationTerm = async (
	id: string,
	payload: UpdateTermRequest,
): Promise<ModerationTerm> =>
	apiPatch<ModerationTerm>(`${BASE}/terms/${encodeURIComponent(id)}`, payload);

export const deleteModerationTerm = async (id: string): Promise<void> =>
	apiDelete<void>(`${BASE}/terms/${encodeURIComponent(id)}`);

export const importModerationTerms = async (
	payload: ImportTermsRequest,
): Promise<ImportTermsResult> => apiPost<ImportTermsResult>(`${BASE}/terms/import`, payload);

/**
 * 恢复缺失或停用的内置基础种子规则，不影响自定义词条。
 */
export const resetBuiltinModerationTerms = async (): Promise<ImportTermsResult> =>
	apiPost<ImportTermsResult>(`${BASE}/terms/reset-builtin`, {});

/**
 * 构造词库导出下载链接，交由浏览器直下（附带当前会话 cookie）。
 */
export const buildExportTermsUrl = (
	format: "txt" | "csv",
	filter: TermFilterParams = {},
): string => {
	const params = new URLSearchParams({ format });
	if (filter.kind) params.set("kind", filter.kind);
	if (filter.category) params.set("category", filter.category);
	if (filter.source) params.set("source", filter.source);
	if (filter.q?.trim()) params.set("q", filter.q.trim());
	return httpClient.getUri({ url: `${BASE}/terms/export`, params });
};

export const listModerationBlacklist = async (
	filter: BlacklistFilterParams = {},
): Promise<BlacklistEntry[]> => {
	const params = new URLSearchParams();
	if (filter.kind) params.set("kind", filter.kind);
	if (filter.q?.trim()) params.set("q", filter.q.trim());
	const qs = params.toString();
	return apiGet<BlacklistEntry[]>(`${BASE}/blacklist${qs ? `?${qs}` : ""}`);
};

export const createModerationBlacklist = async (
	payload: CreateBlacklistRequest,
): Promise<BlacklistEntry> => apiPost<BlacklistEntry>(`${BASE}/blacklist`, payload);

export const updateModerationBlacklist = async (
	id: string,
	payload: UpdateBlacklistRequest,
): Promise<BlacklistEntry> =>
	apiPatch<BlacklistEntry>(`${BASE}/blacklist/${encodeURIComponent(id)}`, payload);

export const deleteModerationBlacklist = async (id: string): Promise<void> =>
	apiDelete<void>(`${BASE}/blacklist/${encodeURIComponent(id)}`);

/**
 * 只读试测沙箱：按当前内存快照评估样本文本，不产生持久化副作用。
 */
export const testModerationEvaluate = async (
	payload: TestEvaluateRequest,
): Promise<ModerationDecision> => apiPost<ModerationDecision>(`${BASE}/test`, payload);
