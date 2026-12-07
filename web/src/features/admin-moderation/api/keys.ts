import type { BlacklistFilterParams, TermFilterParams } from "../model/types";

export const moderationKeys = {
	all: ["admin-moderation"] as const,
	policies: () => [...moderationKeys.all, "policies"] as const,
	terms: (filter?: TermFilterParams) => [...moderationKeys.all, "terms", filter ?? {}] as const,
	blacklist: (filter?: BlacklistFilterParams) =>
		[...moderationKeys.all, "blacklist", filter ?? {}] as const,
};
