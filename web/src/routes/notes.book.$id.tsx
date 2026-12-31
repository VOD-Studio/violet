import { publicNotebookQueryOptions } from "@entities/note/api/queries";
import type { PublicNotebookDetail } from "@entities/note/model/types";
import { notebookUrl } from "@features/note-browse/model/navigation";
import { NotebookDetailPage } from "@features/note-browse/ui/NotebookDetailPage";
import { ApiError } from "@shared/api/error";
import { createFileRoute, notFound } from "@tanstack/react-router";

export const Route = createFileRoute("/notes/book/$id")({
	staticData: { navTitle: (book: PublicNotebookDetail | null) => book?.title ?? null },
	loader: async ({ context: { queryClient }, params }) => {
		try {
			return await queryClient.ensureQueryData(publicNotebookQueryOptions(params.id));
		} catch (error) {
			if (error instanceof ApiError && error.status === 404) throw notFound();
			throw error;
		}
	},
	head: ({ loaderData: book }) => {
		if (!book) return { meta: [] };
		const pageUrl = notebookUrl(book.id);
		const description =
			book.description || `笔记本《${book.title}》，共 ${book.note_count} 篇笔记`;
		return {
			meta: [
				{ title: `${book.title} · 笔记本` },
				{ name: "description", content: description },
				{ property: "og:title", content: book.title },
				{ property: "og:description", content: description },
				{ property: "og:url", content: pageUrl },
			],
			links: [{ rel: "canonical", href: pageUrl }],
		};
	},
	component: NotebookDetailRoute,
});

function NotebookDetailRoute() {
	const { id } = Route.useParams();
	return <NotebookDetailPage bookId={id} />;
}
