import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type {
	BlacklistFilterParams,
	CreateBlacklistRequest,
	CreateTermRequest,
	ImportTermsRequest,
	ModerationScene,
	TermFilterParams,
	TestEvaluateRequest,
	UpdateBlacklistRequest,
	UpdateScenePolicyRequest,
	UpdateTermRequest,
} from "../model/types";
import {
	createModerationBlacklist,
	createModerationTerm,
	deleteModerationBlacklist,
	deleteModerationTerm,
	importModerationTerms,
	listModerationBlacklist,
	listModerationPolicies,
	listModerationTerms,
	resetBuiltinModerationTerms,
	testModerationEvaluate,
	updateModerationBlacklist,
	updateModerationPolicy,
	updateModerationTerm,
} from "./client";
import { moderationKeys } from "./keys";

export const useModerationPolicies = () =>
	useQuery({
		queryKey: moderationKeys.policies(),
		queryFn: listModerationPolicies,
	});

export const useUpdateModerationPolicy = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({
			scene,
			payload,
		}: {
			scene: ModerationScene;
			payload: UpdateScenePolicyRequest;
		}) => updateModerationPolicy(scene, payload),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: moderationKeys.policies() });
			toast.success("场景风控策略已保存并生效");
		},
		onError: (err: Error) => toast.error(err.message || "保存策略失败"),
	});
};

export const useModerationTerms = (filter: TermFilterParams) =>
	useQuery({
		queryKey: moderationKeys.terms(filter),
		queryFn: () => listModerationTerms(filter),
	});

export const useCreateModerationTerm = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (payload: CreateTermRequest) => createModerationTerm(payload),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: [...moderationKeys.all, "terms"] });
			toast.success("规则已添加");
		},
		onError: (err: Error) => toast.error(err.message || "添加规则失败"),
	});
};

export const useUpdateModerationTerm = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id, payload }: { id: string; payload: UpdateTermRequest }) =>
			updateModerationTerm(id, payload),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: [...moderationKeys.all, "terms"] });
			toast.success("规则已更新");
		},
		onError: (err: Error) => toast.error(err.message || "更新规则失败"),
	});
};

export const useDeleteModerationTerm = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => deleteModerationTerm(id),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: [...moderationKeys.all, "terms"] });
			toast.success("规则已删除");
		},
		onError: (err: Error) => toast.error(err.message || "删除规则失败"),
	});
};

export const useImportModerationTerms = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (payload: ImportTermsRequest) => importModerationTerms(payload),
		onSuccess: (res) => {
			qc.invalidateQueries({ queryKey: [...moderationKeys.all, "terms"] });
			toast.success(
				`导入完成：新增 ${res.created} 条，更新 ${res.updated} 条，跳过 ${res.skipped} 条`,
			);
		},
		onError: (err: Error) => toast.error(err.message || "批量导入失败"),
	});
};

export const useResetBuiltinModerationTerms = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: resetBuiltinModerationTerms,
		onSuccess: (res) => {
			qc.invalidateQueries({ queryKey: [...moderationKeys.all, "terms"] });
			toast.success(`已恢复内置规则（新增 ${res.created} 条，重新启用 ${res.updated} 条）`);
		},
		onError: (err: Error) => toast.error(err.message || "恢复内置规则失败"),
	});
};

export const useModerationBlacklist = (filter: BlacklistFilterParams) =>
	useQuery({
		queryKey: moderationKeys.blacklist(filter),
		queryFn: () => listModerationBlacklist(filter),
	});

export const useCreateModerationBlacklist = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (payload: CreateBlacklistRequest) => createModerationBlacklist(payload),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: [...moderationKeys.all, "blacklist"] });
			toast.success("已加入黑名单");
		},
		onError: (err: Error) => toast.error(err.message || "添加黑名单失败"),
	});
};

export const useUpdateModerationBlacklist = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id, payload }: { id: string; payload: UpdateBlacklistRequest }) =>
			updateModerationBlacklist(id, payload),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: [...moderationKeys.all, "blacklist"] });
			toast.success("黑名单已更新");
		},
		onError: (err: Error) => toast.error(err.message || "更新黑名单失败"),
	});
};

export const useDeleteModerationBlacklist = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => deleteModerationBlacklist(id),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: [...moderationKeys.all, "blacklist"] });
			toast.success("已移出黑名单");
		},
		onError: (err: Error) => toast.error(err.message || "删除黑名单失败"),
	});
};

export const useTestModerationEvaluate = () =>
	useMutation({
		mutationFn: (payload: TestEvaluateRequest) => testModerationEvaluate(payload),
		onError: (err: Error) => toast.error(err.message || "试测失败"),
	});
