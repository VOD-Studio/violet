import { ApiError } from "@shared/api/error";
import {
	apiDelete,
	apiGet,
	apiGetPaged,
	apiPatch,
	apiPost,
	apiPut,
	ensureCSRFToken,
} from "@shared/api/request";
import type { PagedResponse, PageQuery } from "@shared/api/types";
import type {
	CreateResumePayload,
	CreateResumeSharePayload,
	PublicResumeDTO,
	PublishResumePayload,
	ResumeAdminMemberDetailDTO,
	ResumeAdminPublicDTO,
	ResumeAdminSettingsDTO,
	ResumeDetailDTO,
	ResumeExportJSONDTO,
	ResumeQuotaDTO,
	ResumeRendererHealthDTO,
	ResumeRevisionDTO,
	ResumeShareLinkDTO,
	ResumeSummaryDTO,
	SaveResumePayload,
	SetPrimaryResumePayload,
	SharedResumeResponseDTO,
	UpdateResumeSharePayload,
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

export const fetchAdminResumeRendererHealth = (): Promise<ResumeRendererHealthDTO> =>
	apiGet<ResumeRendererHealthDTO>("/admin/resumes/renderer-health");

/** 请求独立内网 PDF 渲染服务排空在途任务并平滑重启常驻 Chromium（需 resume:manage 权限） */
export const restartAdminResumeRenderer = (): Promise<null> =>
	apiPost<null>("/admin/resumes/renderer-restart");

/** 查询成员名下全部简历标题/状态与只读私密短链统计（不含正文，需 resume:view 权限） */
export const fetchAdminResumeMemberDetail = (userId: string): Promise<ResumeAdminMemberDetailDTO> =>
	apiGet<ResumeAdminMemberDetailDTO>(`/admin/resumes/members/${encodeURIComponent(userId)}`);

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

/** 从 RFC 5987 Content-Disposition 响应头解析文件名 */
export function parseContentDispositionFilename(header: string | null, fallback: string): string {
	if (!header) return fallback;
	const utf8Match = header.match(/filename\*\s*=\s*UTF-8''([^;\s]+)/i);
	if (utf8Match?.[1]) {
		try {
			const decoded = decodeURIComponent(utf8Match[1]);
			if (decoded.trim()) return decoded.trim();
		} catch {
			// 解码失败回退到 ASCII filename
		}
	}
	const asciiMatch = header.match(/filename\s*=\s*"?([^";\n]+)"?/i);
	if (asciiMatch?.[1]?.trim()) {
		return asciiMatch[1].trim();
	}
	return fallback;
}

export interface DownloadPDFResult {
	filename: string;
	pageCount: number;
	cacheHit: boolean;
}

/**
 * 调用后端服务端 PDF 导出端点并触发浏览器下载。
 *
 * @param endpoint - 相对 `/api/v1` 的路径（如 `/resume/pdf`、`/me/resumes/:id/pdf?target=draft`）
 * @param fallbackFilename - 响应头缺失时的兜底文件名
 */
export async function downloadResumePDF(
	endpoint: string,
	fallbackFilename = "resume.pdf",
): Promise<DownloadPDFResult> {
	const base = (import.meta.env.VITE_API_BASE_URL || "/api/v1").replace(/\/$/, "");
	const path = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
	const resp = await fetch(`${base}${path}`, {
		method: "GET",
		credentials: "include",
	});

	if (!resp.ok) {
		let code = "PDF_RENDER_FAILED";
		let message = "导出 PDF 失败，请稍后重试";
		try {
			const errJson = (await resp.json()) as { error?: string; message?: string };
			if (errJson.error) code = errJson.error;
			if (errJson.message) message = errJson.message;
		} catch {
			// 非 JSON 错误体保留默认文案
		}
		throw new ApiError({ error: code, message, status: resp.status });
	}

	const blob = await resp.blob();
	const filename = parseContentDispositionFilename(
		resp.headers.get("Content-Disposition"),
		fallbackFilename,
	);
	const pageCount = Number(resp.headers.get("X-Resume-Page-Count") ?? "1") || 1;
	const cacheHit = resp.headers.get("X-Resume-PDF-Cache") === "HIT";

	const objectUrl = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = objectUrl;
	a.download = filename;
	document.body.appendChild(a);
	a.click();
	a.remove();
	URL.revokeObjectURL(objectUrl);

	return { filename, pageCount, cacheHit };
}

export const fetchMyResumeShares = (resumeId: string): Promise<ResumeShareLinkDTO[]> =>
	apiGet<ResumeShareLinkDTO[]>(`/me/resumes/${encodeURIComponent(resumeId)}/shares`);

export const createMyResumeShare = (
	resumeId: string,
	payload: CreateResumeSharePayload,
): Promise<ResumeShareLinkDTO> =>
	apiPost<ResumeShareLinkDTO>(`/me/resumes/${encodeURIComponent(resumeId)}/shares`, payload);

export const updateMyResumeShare = (
	resumeId: string,
	shareId: string,
	payload: UpdateResumeSharePayload,
): Promise<ResumeShareLinkDTO> =>
	apiPatch<ResumeShareLinkDTO>(
		`/me/resumes/${encodeURIComponent(resumeId)}/shares/${encodeURIComponent(shareId)}`,
		payload,
	);

export const revokeMyResumeShare = (resumeId: string, shareId: string): Promise<void> =>
	apiDelete(`/me/resumes/${encodeURIComponent(resumeId)}/shares/${encodeURIComponent(shareId)}`);

/**
 * 按短链令牌读取脱敏发布版简历。
 *
 * 设有访问码且未验码时返回 200 `{ requires_passcode: true, resume: null }` 而非 401；
 * 过期、吊销或不存在的链接统一返回 404 防枚举。
 */
export const fetchSharedResume = (token: string): Promise<SharedResumeResponseDTO> =>
	apiGet<SharedResumeResponseDTO>(`/resumes/shared/${encodeURIComponent(token)}`);

/**
 * 校验私密短链访问码；通过后由服务端下发作用域限定于该短链路径的短期 HttpOnly Cookie。
 *
 * @remarks 匿名访客直达 `/r/$token` 时可能尚未持有 CSRF Cookie，提交前先补齐令牌；
 * 服务端附带按 IP 限流（防爆破），连续错码将返回 429。
 */
export const verifySharedResumePasscode = async (
	token: string,
	passcode: string,
): Promise<{ verified: boolean }> => {
	await ensureCSRFToken();
	// 访客验码 401 表示访问码错误而非登录态失效，不触发全局登录弹窗
	return apiPost<{ verified: boolean }>(
		`/resumes/shared/${encodeURIComponent(token)}/verify`,
		{ passcode },
		{ __skipAuthDialog: true },
	);
};

/** 拼装私密短链的完整可复制地址（SSR/测试环境回退相对路径） */
export function buildResumeShareURL(token: string, origin?: string): string {
	const path = `/r/${encodeURIComponent(token)}`;
	const resolvedOrigin =
		origin ??
		(typeof window !== "undefined" && window.location?.origin ? window.location.origin : "");
	return resolvedOrigin ? `${resolvedOrigin.replace(/\/$/, "")}${path}` : path;
}
