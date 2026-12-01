import { adminPostsRootKey } from "@entities/post/api/admin-list";
import type { PostViewQuery } from "../model/types";

/** adminPostKeys - 后台文章 query key 工厂 */
export const adminPostKeys = {
	/** 模块根 */
	all: adminPostsRootKey,
	/** 详情维度 */
	details: () => [...adminPostKeys.all, "detail"] as const,
	/** 具体详情，按 ID */
	detail: (id: string) => [...adminPostKeys.details(), id] as const,
	/** 历史版本维度 */
	versions: (postId: string) => [...adminPostKeys.detail(postId), "versions"] as const,
	/** 具体历史版本，按版本 ID */
	version: (versionId: string) => [...adminPostsRootKey, "versions", versionId] as const,
	views: ({ postId, ...page }: PostViewQuery) =>
		[...adminPostKeys.detail(postId), "views", page] as const,
};
