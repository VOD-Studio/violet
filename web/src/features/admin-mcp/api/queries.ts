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
 */
export const useCreatePAT = () => {
	const qc = useQueryClient();
	return useMutation({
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
 * @remarks 走 mutation 不进查询缓存，凭据仅暂存在页面 state 中，收起即丢弃。
 */
export const useRevealPAT = () =>
	useMutation({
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
