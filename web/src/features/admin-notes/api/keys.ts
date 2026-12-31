import type { AdminNoteListQuery } from "@features/admin-notes/model/types";

/** 后台笔记与笔记本 query key 工厂。 */
export const adminNoteKeys = {
	all: ["admin-notes"] as const,
	lists: () => [...adminNoteKeys.all, "list"] as const,
	list: (query: AdminNoteListQuery) => [...adminNoteKeys.lists(), query] as const,
	/** 挂在 lists 下，增删改后与列表一起失效。 */
	counts: (status: string) => [...adminNoteKeys.lists(), "counts", status] as const,
	notebooks: () => [...adminNoteKeys.all, "notebooks"] as const,
	details: () => [...adminNoteKeys.all, "detail"] as const,
	detail: (id: string) => [...adminNoteKeys.details(), id] as const,
	postDraft: (id: string) => [...adminNoteKeys.all, "post-draft", id] as const,
};
