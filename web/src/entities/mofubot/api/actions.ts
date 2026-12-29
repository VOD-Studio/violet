import { apiGet, apiPost } from "@shared/api/request";
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";

export type MofuBotActionKind =
	| "pick_send"
	| "pick_unmute"
	| "pick_invite"
	| "pick_task"
	| "manage_task";

export interface MofuBotActionOption {
	id: string;
	label: string;
	description?: string;
	badge?: string;
	meta?: string;
	peer?: string;
	active?: boolean;
}

export interface MofuBotActionCardResult {
	status: "ok" | "rejected" | "error";
	message: string;
	at: string;
}

export interface MofuBotActionCard {
	id: string;
	kind: MofuBotActionKind;
	title: string;
	description?: string;
	options: MofuBotActionOption[];
	default_option?: string;
	message?: string;
	needs_message?: boolean;
	target_user_id?: string;
	target_name?: string;
	triggers?: string[];
	submit_text?: string;
	expires_at: string;
	result?: MofuBotActionCardResult | null;
}

export interface SubmitMofuBotActionInput {
	cancel?: boolean;
	option_id?: string;
	message?: string;
	triggers?: string[];
	sub_action?: "toggle" | "delete";
}

/** 内容仅限发起者本人查看和操作，换账号或退出登录后必须丢弃。 */
const meta = { sessionScoped: true, viewerDependent: true };

const actionKeys = {
	all: ["mofubot", "action"] as const,
	card: (id: string) => [...actionKeys.all, id] as const,
};

export const mofuBotActionCardQuery = (id: string) =>
	queryOptions({
		queryKey: actionKeys.card(id),
		queryFn: () => apiGet<MofuBotActionCard>(`/mofubot/actions/${encodeURIComponent(id)}`),
		staleTime: 10_000,
		retry: false,
		refetchInterval: ({ state }) =>
			state.data && !state.data.result && !state.error
				? Math.min(
						Math.max(Date.parse(state.data.expires_at) - Date.now(), 5000),
						30 * 60_000,
					)
				: false,
		meta,
	});

export function useSubmitMofuBotAction(id: string) {
	const client = useQueryClient();
	return useMutation({
		mutationFn: (input: SubmitMofuBotActionInput) =>
			apiPost<MofuBotActionCard>(`/mofubot/actions/${encodeURIComponent(id)}`, input),
		onSuccess: (updated) => {
			client.setQueryData(actionKeys.card(id), updated);
		},
	});
}
