import type { PageQuery } from "@shared/api/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
	CreateResumePayload,
	PublishResumePayload,
	ResumeExportJSONDTO,
	SaveResumePayload,
	SetPrimaryResumePayload,
} from "../model/types";
import {
	adminUnpublishResume,
	cloneMyResume,
	createMyResume,
	deleteMyResume,
	fetchAdminPublicResumes,
	fetchAdminResumeRendererHealth,
	fetchAdminResumeSettings,
	fetchMyResume,
	fetchMyResumeQuota,
	fetchMyResumeRevisions,
	fetchMyResumes,
	fetchSitePublicResume,
	fetchUserPublicResume,
	importMyResumeJSON,
	publishMyResume,
	restoreMyResumeRevision,
	saveMyResume,
	setPrimaryMyResume,
	updateAdminResumeSettings,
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
