import { noteSidebarQueryOptions, publishedNotesQueryOptions } from "@entities/note/api/queries";
import { NOTES_PAGE_LIMIT } from "@features/note-browse/model/display";
import { parseNotesSearch } from "@features/note-browse/model/navigation";
import { NotesPage } from "@features/note-browse/ui/NotesPage";
import { tagKeys } from "@features/tags/api/keys";
import { fetchTags } from "@features/tags/api/queries";
import { SITE_URL } from "@shared/config/env";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/notes/")({
	validateSearch: parseNotesSearch,
	loaderDeps: ({ search }) => search,
	loader: async ({ context: { queryClient }, deps }) => {
		await Promise.all([
			queryClient.ensureQueryData(
				publishedNotesQueryOptions({
					q: deps.q,
					type: deps.type,
					notebook_id: deps.notebook_id,
					tag: deps.tag,
					project_id: deps.project_id,
					limit: NOTES_PAGE_LIMIT,
				}),
			),
			queryClient.prefetchQuery(noteSidebarQueryOptions()),
			queryClient.prefetchQuery({ queryKey: tagKeys.list(), queryFn: fetchTags }),
		]);
	},
	head: () => ({
		meta: [
			{ title: "笔记" },
			{ name: "description", content: "随记、主题笔记、踩坑沉淀与轻量笔记本" },
		],
		links: [{ rel: "canonical", href: `${SITE_URL.replace(/\/+$/, "")}/notes` }],
	}),
	component: NotesRoute,
});

function NotesRoute() {
	const search = Route.useSearch();
	const navigate = Route.useNavigate();
	return (
		<NotesPage
			search={search}
			onSearchChange={(next) => void navigate({ search: next, resetScroll: false })}
		/>
	);
}
