import type { PageQuery } from "@shared/api/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
	CreateResumePayload,
	CreateResumeSharePayload,
	PublishResumePayload,
	ResumeExportJSONDTO,
	SaveResumePayload,
	SetPrimaryResumePayload,
	UpdateResumeSharePayload,
} from "../model/types";
import {
	adminUnpublishResume,
	cloneMyResume,
	createMyResume,
	createMyResumeShare,
	deleteMyResume,
	fetchAdminPublicResumes,
	fetchAdminResumeMemberDetail,
	fetchAdminResumeRendererHealth,
	fetchAdminResumeSettings,
	fetchMyResume,
	fetchMyResumeQuota,
	fetchMyResumeRevisions,
	fetchMyResumeShares,
	fetchMyResumes,
	fetchSharedResume,
	fetchSitePublicResume,
	fetchUserPublicResume,
	importMyResumeJSON,
	publishMyResume,
	restartAdminResumeRenderer,
	restoreMyResumeRevision,
	revokeMyResumeShare,
	saveMyResume,
	setPrimaryMyResume,
	updateAdminResumeSettings,
	updateMyResumeShare,
	verifySharedResumePasscode,
} from "./client";
import { resumeKeys } from "./keys";

export const useMyResumes = (enabled = true) =>
	useQuery({
		queryKey: resumeKeys.mineList(),
		queryFn: fetchMyResumes,
		enabled,
	});

export const useMyResumeQuota = (enabled = true) =>
	useQuery({
		queryKey: resumeKeys.mineQuota(),
		queryFn: fetchMyResumeQuota,
		enabled,
	});

export const useMyResume = (id: string, enabled = true) =>
	useQuery({
		queryKey: resumeKeys.mineDetail(id),
		queryFn: () => fetchMyResume(id),
		enabled: enabled && Boolean(id),
	});

export const useMyResumeRevisions = (id: string, enabled = true) =>
	useQuery({
		queryKey: resumeKeys.revisions(id),
		queryFn: () => fetchMyResumeRevisions(id),
		enabled: enabled && Boolean(id),
	});

export const useSitePublicResume = () =>
	useQuery({
		queryKey: resumeKeys.sitePublic(),
		queryFn: fetchSitePublicResume,
		retry: false,
	});

export const useUserPublicResume = (username: string, enabled = true) =>
	useQuery({
		queryKey: resumeKeys.userPublic(username),
		queryFn: () => fetchUserPublicResume(username),
		enabled: enabled && Boolean(username),
		retry: false,
	});

export const useCreateMyResume = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (payload?: CreateResumePayload) => createMyResume(payload),
		onSuccess: (created) => {
			qc.setQueryData(resumeKeys.mineDetail(created.id), created);
			void qc.invalidateQueries({ queryKey: resumeKeys.mineList() });
			void qc.invalidateQueries({ queryKey: resumeKeys.mineQuota() });
		},
	});
};

export const useCloneMyResume = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id, title }: { id: string; title?: string }) => cloneMyResume(id, title),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: resumeKeys.mineList() });
			void qc.invalidateQueries({ queryKey: resumeKeys.mineQuota() });
		},
	});
};

export const useSaveMyResume = (id: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (payload: SaveResumePayload) => saveMyResume(id, payload),
		onSuccess: (updated) => {
			qc.setQueryData(resumeKeys.mineDetail(id), updated);
			void qc.invalidateQueries({ queryKey: resumeKeys.mineList() });
		},
	});
};

export const useDeleteMyResume = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id, expectedVersion }: { id: string; expectedVersion: number }) =>
			deleteMyResume(id, expectedVersion),
		onSuccess: (_data, vars) => {
			qc.removeQueries({ queryKey: resumeKeys.mineDetail(vars.id) });
			void qc.invalidateQueries({ queryKey: resumeKeys.mineList() });
			void qc.invalidateQueries({ queryKey: resumeKeys.mineQuota() });
		},
	});
};

export const usePublishMyResume = (id: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (payload: PublishResumePayload) => publishMyResume(id, payload),
		onSuccess: (updated) => {
			qc.setQueryData(resumeKeys.mineDetail(id), updated);
			void qc.invalidateQueries({ queryKey: resumeKeys.mineList() });
			void qc.invalidateQueries({ queryKey: resumeKeys.revisions(id) });
			void qc.invalidateQueries({ queryKey: [...resumeKeys.all, "public"] });
		},
	});
};

export const useSetPrimaryMyResume = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id, payload }: { id: string; payload: SetPrimaryResumePayload }) =>
			setPrimaryMyResume(id, payload),
		onSuccess: (updated, vars) => {
			qc.setQueryData(resumeKeys.mineDetail(vars.id), updated);
			void qc.invalidateQueries({ queryKey: resumeKeys.mineList() });
			void qc.invalidateQueries({ queryKey: [...resumeKeys.all, "public"] });
		},
	});
};

export const useRestoreMyResumeRevision = (id: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ revId, expectedVersion }: { revId: string; expectedVersion: number }) =>
			restoreMyResumeRevision(id, revId, expectedVersion),
		onSuccess: (updated) => {
			qc.setQueryData(resumeKeys.mineDetail(id), updated);
			void qc.invalidateQueries({ queryKey: resumeKeys.mineList() });
		},
	});
};

export const useImportMyResumeJSON = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (payload: ResumeExportJSONDTO) => importMyResumeJSON(payload),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: resumeKeys.mineList() });
			void qc.invalidateQueries({ queryKey: resumeKeys.mineQuota() });
		},
	});
};

export const useAdminResumeSettings = (enabled = true) =>
	useQuery({
		queryKey: resumeKeys.adminSettings(),
		queryFn: fetchAdminResumeSettings,
		enabled,
	});

export const useAdminResumeRendererHealth = (enabled = true) =>
	useQuery({
		queryKey: resumeKeys.adminRendererHealth(),
		queryFn: fetchAdminResumeRendererHealth,
		enabled,
		staleTime: 15_000,
		refetchOnWindowFocus: false,
	});

/** 查询后台成员简历治理详情抽屉数据（仅元数据，不含正文） */
export const useAdminResumeMemberDetail = (userId: string | null, enabled = true) =>
	useQuery({
		queryKey: resumeKeys.adminMemberDetail(userId ?? ""),
		queryFn: () => fetchAdminResumeMemberDetail(userId ?? ""),
		enabled: enabled && Boolean(userId),
	});

/** 手动触发内网 PDF 渲染服务平滑重启，完成后自动刷新健康指标 */
export const useRestartAdminResumeRenderer = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: restartAdminResumeRenderer,
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: resumeKeys.adminRendererHealth() });
		},
	});
};

export const useUpdateAdminResumeSettings = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: updateAdminResumeSettings,
		onSuccess: (updated) => {
			qc.setQueryData(resumeKeys.adminSettings(), updated);
			void qc.invalidateQueries({ queryKey: resumeKeys.sitePublic() });
		},
	});
};

export const useAdminPublicResumes = (query: PageQuery & { q?: string } = {}, enabled = true) =>
	useQuery({
		queryKey: resumeKeys.adminPublicList(query),
		queryFn: () => fetchAdminPublicResumes(query),
		enabled,
	});

export const useAdminUnpublishResume = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
			adminUnpublishResume(id, reason),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: [...resumeKeys.all, "admin"] });
			void qc.invalidateQueries({ queryKey: [...resumeKeys.all, "public"] });
		},
	});
};

export const useMyResumeShares = (resumeId: string, enabled = true) =>
	useQuery({
		queryKey: resumeKeys.shares(resumeId),
		queryFn: () => fetchMyResumeShares(resumeId),
		enabled: enabled && Boolean(resumeId),
	});

export const useCreateMyResumeShare = (resumeId: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (payload: CreateResumeSharePayload) => createMyResumeShare(resumeId, payload),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: resumeKeys.shares(resumeId) });
			void qc.invalidateQueries({ queryKey: resumeKeys.mineList() });
		},
	});
};

export const useUpdateMyResumeShare = (resumeId: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({
			shareId,
			payload,
		}: {
			shareId: string;
			payload: UpdateResumeSharePayload;
		}) => updateMyResumeShare(resumeId, shareId, payload),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: resumeKeys.shares(resumeId) });
		},
	});
};

export const useRevokeMyResumeShare = (resumeId: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (shareId: string) => revokeMyResumeShare(resumeId, shareId),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: resumeKeys.shares(resumeId) });
			void qc.invalidateQueries({ queryKey: resumeKeys.mineList() });
		},
	});
};

/**
 * 访客按短链 token 查询分享简历；禁用自动重试，避免 404 失效链接反复请求。
 */
export const useSharedResume = (token: string, enabled = true) =>
	useQuery({
		queryKey: resumeKeys.sharedByToken(token),
		queryFn: () => fetchSharedResume(token),
		enabled: enabled && Boolean(token),
		retry: false,
	});

/**
 * 提交访问码并下发短期 HttpOnly Cookie；成功后主动失效同 token 查询以拉取解锁后的脱敏简历。
 */
export const useVerifySharedResumePasscode = (token: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (passcode: string) => verifySharedResumePasscode(token, passcode),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: resumeKeys.sharedByToken(token) });
		},
	});
};
