import type {
	AdminNote,
	AdminNotebook,
	AdminNoteListQuery,
	AdminNoteSummary,
	AdminNoteTypeCounts,
	NotePostDraft,
	NoteStatus,
} from "@features/admin-notes/model/types";
import { apiGet, apiGetPaged } from "@shared/api/request";
import type { PagedResponse } from "@shared/api/types";
import { useQuery } from "@tanstack/react-query";
import { adminNoteKeys } from "./keys";

/** 读取后台笔记列表（含草稿）。 */
export function fetchAdminNotes(
	query: AdminNoteListQuery = {},
): Promise<PagedResponse<AdminNoteSummary>> {
	return apiGetPaged<AdminNoteSummary>("/admin/notes", { params: query });
}

/** 后台笔记列表查询。 */
export function useAdminNotes(query: AdminNoteListQuery = {}) {
	return useQuery({
		queryKey: adminNoteKeys.list(query),
		queryFn: () => fetchAdminNotes(query),
	});
}

/** 各手写类型数量；status 与列表的状态筛选一致。 */
export function useAdminNoteCounts(status?: NoteStatus) {
	return useQuery({
		queryKey: adminNoteKeys.counts(status ?? ""),
		queryFn: ({ signal }) =>
			apiGet<AdminNoteTypeCounts>("/admin/notes/counts", { params: { status }, signal }),
	});
}

/** 读取后台笔记本列表。 */
export function useAdminNotebooks() {
	return useQuery({
		queryKey: adminNoteKeys.notebooks(),
		queryFn: ({ signal }) => apiGet<AdminNotebook[]>("/admin/notebooks", { signal }),
	});
}

/** 读取一条后台笔记。 */
export function fetchAdminNote(id: string): Promise<AdminNote> {
	return apiGet<AdminNote>(`/admin/notes/${id}`);
}

/** 后台笔记详情查询。 */
export function useAdminNote(id: string, enabled = true) {
	return useQuery({
		queryKey: adminNoteKeys.detail(id),
		queryFn: () => fetchAdminNote(id),
		enabled: enabled && id.length > 0,
	});
}

/** 手记转出的文章；从未转出时为 null。 */
export function useNotePostDraft(id: string, enabled = true) {
	return useQuery({
		queryKey: adminNoteKeys.postDraft(id),
		queryFn: () => apiGet<NotePostDraft | null>(`/admin/notes/${id}/post-draft`),
		enabled: enabled && id.length > 0,
		meta: { sessionScoped: true },
	});
}
