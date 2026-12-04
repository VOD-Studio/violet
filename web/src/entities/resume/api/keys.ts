import type { PageQuery } from "@shared/api/types";

/** 简历域 TanStack Query key 工厂 */
export const resumeKeys = {
	all: ["resumes"] as const,
	mineList: () => [...resumeKeys.all, "mine", "list"] as const,
	mineQuota: () => [...resumeKeys.all, "mine", "quota"] as const,
	mineDetail: (id: string) => [...resumeKeys.all, "mine", "detail", id] as const,
	revisions: (id: string) => [...resumeKeys.all, "mine", "revisions", id] as const,
	shares: (id: string) => [...resumeKeys.all, "mine", "shares", id] as const,
	sharedByToken: (token: string) => [...resumeKeys.all, "shared", token] as const,
	sitePublic: () => [...resumeKeys.all, "public", "site"] as const,
	userPublic: (username: string) =>
		[...resumeKeys.all, "public", "user", username.toLowerCase()] as const,
	adminSettings: () => [...resumeKeys.all, "admin", "settings"] as const,
	adminRendererHealth: () => [...resumeKeys.all, "admin", "renderer-health"] as const,
	adminMemberDetail: (userId: string) =>
		[...resumeKeys.all, "admin", "member-detail", userId] as const,
	adminPublicList: (query: PageQuery & { q?: string }) =>
		[...resumeKeys.all, "admin", "public", query] as const,
};
