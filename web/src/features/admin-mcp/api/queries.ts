import type { PageQuery } from "@shared/api/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { CreatePATRequest, UpdatePATRequest } from "../model/types";
import * as api from "./client";
import { mcpKeys } from "./keys";

/** usePATs - PAT 分页列表 hook */
export const usePATs = (query: PageQuery) =>
	useQuery({
		queryKey: mcpKeys.tokens(query),
		queryFn: () => api.listPATs(query),
	});

/**
 * 创建访问令牌；响应包含刚签发的明文 token，已启用密文存储时可由 useRevealPAT 再次查看。
 *
 * @remarks 设 gcTime=0，调用方交付明文后调用 reset() 即可从 MutationCache 释放凭据。
 */
export const useCreatePAT = () => {
	const qc = useQueryClient();
	return useMutation({
		gcTime: 0,
		mutationFn: (body: CreatePATRequest) => api.createPAT(body),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: mcpKeys.all });
			toast.success("令牌已创建");
		},
		onError: (e: Error) => toast.error(`创建失败：${e.message}`),
	});
};

export const useUpdatePAT = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id, body }: { id: string; body: UpdatePATRequest }) =>
			api.updatePAT(id, body),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: mcpKeys.all });
			toast.success("令牌已更新，原令牌和客户端配置仍可使用");
		},
		onError: (e: Error) => toast.error(`保存失败：${e.message}`),
	});
};

/**
 * 按需取回本人令牌的明文凭据。
 *
 * @remarks 设 gcTime=0 且不进查询缓存；调用方交付明文后应立即调用 reset()，
 * 避免明文继续滞留在 mutation 状态或 MutationCache 中。
 */
export const useRevealPAT = () =>
	useMutation({
		gcTime: 0,
		mutationFn: (id: string) => api.revealPAT(id),
		onError: (e: Error) => toast.error(e.message),
	});

/** useDeletePAT - 吊销 PAT hook */
export const useDeletePAT = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => api.deletePAT(id),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: mcpKeys.all });
			toast.success("令牌已吊销");
		},
		onError: (e: Error) => toast.error(`吊销失败：${e.message}`),
	});
};
