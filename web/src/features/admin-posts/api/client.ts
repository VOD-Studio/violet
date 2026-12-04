import { apiPatch, apiPost } from "@shared/api/request";
import type {
	AdminPost,
	MarkdownDraftInput,
	MarkdownImportHeader,
	PreparedMarkdownFile,
} from "../model/types";

/** 返回顺序与文件头一致，单个文件的解析错误不影响其余文件。 */
export function prepareMarkdownImport(files: readonly MarkdownImportHeader[], signal: AbortSignal) {
	return apiPost<PreparedMarkdownFile[]>(
		"/admin/posts/import-markdown/prepare",
		{ files },
		{ signal },
	);
}

export function createMarkdownDraft(input: MarkdownDraftInput, signal: AbortSignal) {
	return apiPost<AdminPost>("/admin/posts/import-markdown", input, { signal });
}

export function transferPostChapter(postId: string, sourceId: string, targetId: string) {
	return apiPatch(`/admin/series/${sourceId}/chapters/${postId}`, { target_series_id: targetId });
}
