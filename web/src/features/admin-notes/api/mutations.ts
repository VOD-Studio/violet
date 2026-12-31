import { publishedNoteKeys } from "@entities/note/api/keys";
import { adminPostsRootKey } from "@entities/post/api/admin-list";
import type {
	AdminNote,
	AdminNotebook,
	NotebookSaveRequest,
	NotePostDraftResult,
	NoteSaveRequest,
} from "@features/admin-notes/model/types";
import { apiDelete, apiGet, apiPost, apiPut } from "@shared/api/request";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { adminNoteKeys } from "./keys";

function invalidateNoteCaches(queryClient: ReturnType<typeof useQueryClient>, note?: AdminNote) {
	queryClient.invalidateQueries({ queryKey: adminNoteKeys.lists() });
	queryClient.invalidateQueries({ queryKey: adminNoteKeys.notebooks() });
	// 公开侧地址按 ID，无 slug，直接失效整个公开笔记族
	queryClient.invalidateQueries({ queryKey: publishedNoteKeys.all });
	if (note) {
		queryClient.setQueryData(adminNoteKeys.detail(note.id), note);
		if (note.published_at) {
			queryClient.invalidateQueries({
				queryKey: publishedNoteKeys.detail(note.id),
			});
		}
	}
}

/** 创建草稿笔记；正文必填，content_html 由服务端渲染。 */
export function useCreateNote() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (input: NoteSaveRequest) => apiPost<AdminNote>("/admin/notes", input),
		onSuccess: (note) => invalidateNoteCaches(queryClient, note),
	});
}

/** 全量保存笔记；状态与首次发布时间不变。 */
export function useSaveNote(id: string) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (input: NoteSaveRequest) => apiPut<AdminNote>(`/admin/notes/${id}`, input),
		onSuccess: (note) => invalidateNoteCaches(queryClient, note),
	});
}

/** 发布笔记；已发布时幂等。 */
export function usePublishNote(id: string) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: () => apiPost<AdminNote>(`/admin/notes/${id}/publish`),
		onSuccess: (note) => invalidateNoteCaches(queryClient, note),
	});
}

/** 快记结果；发布失败时草稿已经保存，publishError 说明原因。 */
export interface QuickNoteResult {
	note: AdminNote;
	publishError?: string;
}

/**
 * 快记：在清单上方直接创建，publish 为 true 时随后发布。
 * 发布失败不回滚草稿，调用方据 publishError 提示而不重复创建。
 */
export function useQuickNote() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async ({
			request,
			publish,
		}: {
			request: NoteSaveRequest;
			publish: boolean;
		}): Promise<QuickNoteResult> => {
			const draft = await apiPost<AdminNote>("/admin/notes", request);
			if (!publish) return { note: draft };
			try {
				return { note: await apiPost<AdminNote>(`/admin/notes/${draft.id}/publish`) };
			} catch (err) {
				return {
					note: draft,
					publishError: err instanceof Error ? err.message : "发布失败",
				};
			}
		},
		onSuccess: (result) => invalidateNoteCaches(queryClient, result.note),
	});
}

/** 物理删除笔记（note_tags 级联）。 */
export function useDeleteNote(id: string) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: () => apiDelete<null>(`/admin/notes/${id}`),
		onSuccess: () => {
			queryClient.removeQueries({ queryKey: adminNoteKeys.detail(id) });
			queryClient.invalidateQueries({ queryKey: adminNoteKeys.lists() });
			queryClient.invalidateQueries({ queryKey: adminNoteKeys.notebooks() });
			queryClient.invalidateQueries({ queryKey: publishedNoteKeys.all });
		},
	});
}

/** 新建轻量笔记本。 */
export function useCreateNotebook() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (input: NotebookSaveRequest) =>
			apiPost<AdminNotebook>("/admin/notebooks", input),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: adminNoteKeys.notebooks() });
			queryClient.invalidateQueries({ queryKey: publishedNoteKeys.all });
		},
	});
}

/** 编辑轻量笔记本标题与简介。 */
export function useUpdateNotebook() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({ id, ...input }: NotebookSaveRequest & { id: string }) =>
			apiPut<AdminNotebook>(`/admin/notebooks/${id}`, input),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: adminNoteKeys.notebooks() });
			queryClient.invalidateQueries({ queryKey: publishedNoteKeys.all });
		},
	});
}

/** 删除轻量笔记本（不会删除其中的笔记）。 */
export function useDeleteNotebook() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => apiDelete<null>(`/admin/notebooks/${id}`),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: adminNoteKeys.notebooks() });
			queryClient.invalidateQueries({ queryKey: adminNoteKeys.lists() });
			queryClient.invalidateQueries({ queryKey: publishedNoteKeys.all });
		},
	});
}

/**
 * 按已保存的内容把笔记转为文章草稿；已转出过时服务端返回那篇文章，不重复创建。
 */
export function useConvertNoteToPostDraft(id: string) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: () => apiPost<NotePostDraftResult>(`/admin/notes/${id}/post-draft`),
		onSuccess: (result) => {
			queryClient.setQueryData(adminNoteKeys.postDraft(id), result.post);
			if (result.created) {
				queryClient.invalidateQueries({ queryKey: adminPostsRootKey });
			}
		},
	});
}

/**
 * 清单行内切换踩坑「已解决」：读出完整笔记再整组保存属性，正文与标签原样带回。
 */
export function useTogglePitfallResolved() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (id: string) => {
			const note = await apiGet<AdminNote>(`/admin/notes/${id}`);
			const pitfall = note.journal.pitfall;
			if (note.journal.type !== "pitfall" || !pitfall) {
				throw new Error("这条笔记不是踩坑");
			}
			return apiPut<AdminNote>(`/admin/notes/${id}`, {
				title: note.title,
				content_md: note.content_md,
				tags: note.tags,
				journal: { ...note.journal, pitfall: { ...pitfall, resolved: !pitfall.resolved } },
			});
		},
		onSuccess: (note) => invalidateNoteCaches(queryClient, note),
	});
}

/** 清单行内把笔记转成文章草稿；已转出过时服务端返回那篇文章。 */
export function useConvertListedNoteToPostDraft() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => apiPost<NotePostDraftResult>(`/admin/notes/${id}/post-draft`),
		onSuccess: (result, id) => {
			queryClient.setQueryData(adminNoteKeys.postDraft(id), result.post);
			if (result.created) {
				queryClient.invalidateQueries({ queryKey: adminPostsRootKey });
			}
		},
	});
}
