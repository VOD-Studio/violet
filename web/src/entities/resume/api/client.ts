import { apiDelete, apiGet, apiGetPaged, apiPost, apiPut } from "@shared/api/request";
import type { PagedResponse, PageQuery } from "@shared/api/types";
import type {
	CreateResumePayload,
	PublicResumeDTO,
	PublishResumePayload,
	ResumeAdminPublicDTO,
	ResumeAdminSettingsDTO,
	ResumeDetailDTO,
	ResumeExportJSONDTO,
	ResumeQuotaDTO,
	ResumeRevisionDTO,
	ResumeSummaryDTO,
	SaveResumePayload,
	SetPrimaryResumePayload,
} from "../model/types";

export const fetchMyResumes = (): Promise<ResumeSummaryDTO[]> =>
	apiGet<ResumeSummaryDTO[]>("/me/resumes");

export const fetchMyResumeQuota = (): Promise<ResumeQuotaDTO> =>
	apiGet<ResumeQuotaDTO>("/me/resumes/quota");

export const fetchMyResume = (id: string): Promise<ResumeDetailDTO> =>
	apiGet<ResumeDetailDTO>(`/me/resumes/${encodeURIComponent(id)}`);

export const createMyResume = (payload: CreateResumePayload = {}): Promise<ResumeDetailDTO> =>
	apiPost<ResumeDetailDTO>("/me/resumes", payload);

export const cloneMyResume = (id: string, title?: string): Promise<ResumeDetailDTO> =>
	apiPost<ResumeDetailDTO>(`/me/resumes/${encodeURIComponent(id)}/clone`, { title: title ?? "" });

export const saveMyResume = (id: string, payload: SaveResumePayload): Promise<ResumeDetailDTO> =>
	apiPut<ResumeDetailDTO>(`/me/resumes/${encodeURIComponent(id)}`, payload);

export const deleteMyResume = (id: string, expectedVersion: number): Promise<null> =>
	apiDelete<null>(`/me/resumes/${encodeURIComponent(id)}`, {
		params: { expected_version: expectedVersion },
	});

export const publishMyResume = (
	id: string,
	payload: PublishResumePayload,
): Promise<ResumeDetailDTO> =>
	apiPost<ResumeDetailDTO>(`/me/resumes/${encodeURIComponent(id)}/publish`, payload);

export const setPrimaryMyResume = (
	id: string,
	payload: SetPrimaryResumePayload,
): Promise<ResumeDetailDTO> =>
	apiPost<ResumeDetailDTO>(`/me/resumes/${encodeURIComponent(id)}/primary`, payload);

export const fetchMyResumeRevisions = (id: string): Promise<ResumeRevisionDTO[]> =>
	apiGet<ResumeRevisionDTO[]>(`/me/resumes/${encodeURIComponent(id)}/revisions`);

export const restoreMyResumeRevision = (
	id: string,
	revId: string,
	expectedVersion: number,
): Promise<ResumeDetailDTO> =>
	apiPost<ResumeDetailDTO>(
		`/me/resumes/${encodeURIComponent(id)}/revisions/${encodeURIComponent(revId)}/restore`,
		{ expected_version: expectedVersion },
	);

export const exportMyResumeJSON = (
	id: string,
	target: "draft" | "published" = "draft",
): Promise<ResumeExportJSONDTO> =>
	apiGet<ResumeExportJSONDTO>(`/me/resumes/${encodeURIComponent(id)}/export`, {
		params: { target },
	});

export const importMyResumeJSON = (payload: ResumeExportJSONDTO): Promise<ResumeDetailDTO> =>
	apiPost<ResumeDetailDTO>("/me/resumes/import", payload);

export const fetchSitePublicResume = (): Promise<PublicResumeDTO> =>
	apiGet<PublicResumeDTO>("/resume");

export const fetchUserPublicResume = (username: string): Promise<PublicResumeDTO> =>
	apiGet<PublicResumeDTO>(`/users/${encodeURIComponent(username)}/resume`);

export const fetchAdminResumeSettings = (): Promise<ResumeAdminSettingsDTO> =>
	apiGet<ResumeAdminSettingsDTO>("/admin/resumes/settings");

export const updateAdminResumeSettings = (payload: {
	default_username?: string;
	max_per_user?: number;
}): Promise<ResumeAdminSettingsDTO> =>
	apiPut<ResumeAdminSettingsDTO>("/admin/resumes/settings", payload);

export const fetchAdminPublicResumes = (
	query: PageQuery & { q?: string } = {},
): Promise<PagedResponse<ResumeAdminPublicDTO>> =>
	apiGetPaged<ResumeAdminPublicDTO>("/admin/resumes/public", { params: query });

export const adminUnpublishResume = (id: string, reason?: string): Promise<null> =>
	apiPost<null>(`/admin/resumes/${encodeURIComponent(id)}/unpublish`, { reason: reason ?? "" });
