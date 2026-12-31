import { publicNotebookQueryOptions, publishedNoteQueryOptions } from "@entities/note/api/queries";
import type { PublicNote } from "@entities/note/model/types";
import { notePreview, noteTitle } from "@features/note-browse/model/display";
import { noteUrl, parseNoteDetailSearch } from "@features/note-browse/model/navigation";
import { NoteDetailPage } from "@features/note-browse/ui/NoteDetailPage";
import { tagKeys } from "@features/tags/api/keys";
import { fetchTags } from "@features/tags/api/queries";
import { ApiError } from "@shared/api/error";
import { createFileRoute, notFound } from "@tanstack/react-router";

export const Route = createFileRoute("/notes/$id")({
	validateSearch: parseNoteDetailSearch,
	loaderDeps: ({ search }) => ({ book: search.book }),
	staticData: { navTitle: (note: PublicNote | null) => note && noteTitle(note) },
	loader: async ({ context: { queryClient }, params, deps }) => {
		try {
			const tasks: Promise<unknown>[] = [
				queryClient.ensureQueryData(publishedNoteQueryOptions(params.id)),
				queryClient.prefetchQuery({ queryKey: tagKeys.list(), queryFn: fetchTags }),
			];
			if (deps.book) {
				tasks.push(queryClient.prefetchQuery(publicNotebookQueryOptions(deps.book)));
			}
			const [note] = (await Promise.all(tasks)) as [PublicNote];
			return note;
		} catch (error) {
			if (error instanceof ApiError && error.status === 404) throw notFound();
			throw error;
		}
	},
	head: ({ loaderData: note }) => {
		if (!note) return { meta: [] };
		const { title, excerpt } = notePreview(note, 120);
		const pageUrl = noteUrl(note.id);
		return {
			meta: [
				{ title },
				{ name: "description", content: excerpt },
				{ property: "og:title", content: title },
				{ property: "og:description", content: excerpt },
				{ property: "og:type", content: "article" },
				{ property: "og:url", content: pageUrl },
			],
			links: [{ rel: "canonical", href: pageUrl }],
		};
	},
	component: NoteDetailRoute,
});

function NoteDetailRoute() {
	const { id } = Route.useParams();
	const { book } = Route.useSearch();
	return <NoteDetailPage noteId={id} bookId={book} />;
}
