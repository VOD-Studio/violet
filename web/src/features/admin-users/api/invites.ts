/**
 * 邀请链接的后台接口与查询（/admin/invites）
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiGetPaged, apiPost } from "@/shared/api/request";
import type { CreatedInviteDTO, CreateInviteRequest, InviteDTO } from "../model/invite";
import { adminUsersKeys } from "./keys";

/** 弹窗里一次看最近的 50 个邀请，足够追溯；更早的以操作日志为准。 */
const INVITE_LIST_LIMIT = 50;

export const listInvites = () =>
	apiGetPaged<InviteDTO>("/admin/invites", { params: { page: 1, limit: INVITE_LIST_LIMIT } });

export const createInvite = (body: CreateInviteRequest) =>
	apiPost<CreatedInviteDTO>("/admin/invites", body);

export const revokeInvite = (id: string) =>
	apiPost<null>(`/admin/invites/${encodeURIComponent(id)}/revoke`);

/** useInvites - 最近生成的邀请链接及其注册情况 */
export const useInvites = (enabled = true) =>
	useQuery({
		queryKey: adminUsersKeys.invites(),
		queryFn: listInvites,
		enabled,
	});

/** useCreateInvite - 生成邀请链接；成功后刷新列表，令牌由调用方展示与复制。 */
export const useCreateInvite = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: createInvite,
		onSuccess: () => qc.invalidateQueries({ queryKey: adminUsersKeys.invites() }),
		onError: (error: Error) => toast.error(`生成邀请链接失败：${error.message}`),
	});
};

/** useRevokeInvite - 撤销邀请链接，已注册的账号不受影响。 */
export const useRevokeInvite = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: revokeInvite,
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: adminUsersKeys.invites() });
			toast.success("邀请链接已撤销");
		},
		onError: (error: Error) => toast.error(`撤销失败：${error.message}`),
	});
};
