import { apiGet, apiPost } from "@shared/api/request";
import { queryOptions, skipToken, useMutation, useQueryClient } from "@tanstack/react-query";

/** 等待本人确认的一次代办。 */
export interface MofuBotConfirmation {
	id: string;
	title: string;
	details?: { label: string; value: string }[];
	/** 难以撤销或影响较大。 */
	danger?: boolean;
	expires_at: string;
}

export interface MofuBotDecision {
	status: "ok" | "error" | "rejected";
	/** 失败原因，成功或取消时为空。 */
	message: string;
}

/** 内容只给本人看，换账号或退出登录后必须丢弃。 */
const meta = { sessionScoped: true, viewerDependent: true };

const confirmationKeys = {
	all: ["mofubot", "confirmation"] as const,
	pending: (id: string) => [...confirmationKeys.all, id, "pending"] as const,
	decision: (id: string) => [...confirmationKeys.all, id, "decision"] as const,
};

/** 不是本人时返回 403，已处理或过期时返回 404。 */
export const mofuBotConfirmationQuery = (id: string) =>
	queryOptions({
		queryKey: confirmationKeys.pending(id),
		queryFn: () =>
			apiGet<MofuBotConfirmation>(`/mofubot/confirmations/${encodeURIComponent(id)}`),
		staleTime: Number.POSITIVE_INFINITY,
		retry: false,
		// 到期后再读一次，由服务端确认已经失效。两边时钟可能有出入，间隔限制在 5 秒到 30 分钟。
		refetchInterval: ({ state }) =>
			state.data && !state.error
				? Math.min(
						Math.max(Date.parse(state.data.expires_at) - Date.now(), 5000),
						30 * 60_000,
					)
				: false,
		refetchIntervalInBackground: true,
		meta,
	});

/** 本次访问中已经做出的决定，消息滚出视口再回来时仍能显示结果。 */
export const mofuBotDecisionQuery = (id: string) =>
	queryOptions<MofuBotDecision>({
		queryKey: confirmationKeys.decision(id),
		queryFn: skipToken,
		staleTime: Number.POSITIVE_INFINITY,
		gcTime: Number.POSITIVE_INFINITY,
		meta,
	});

export function useDecideMofuBotConfirmation(id: string) {
	const client = useQueryClient();
	return useMutation({
		mutationFn: (approve: boolean) =>
			apiPost<MofuBotDecision>(`/mofubot/confirmations/${encodeURIComponent(id)}`, {
				approve,
			}),
		onSuccess: (decision) => {
			client.setQueryData(confirmationKeys.decision(id), decision);
			if (decision.status !== "ok") return;
			// 操作可能改动任意内容；确认本身已经用掉，不需要再读。
			void client.invalidateQueries({
				predicate: ({ queryKey }) =>
					!confirmationKeys.all.every((part, i) => queryKey[i] === part),
			});
		},
	});
}
