import { diaryListQueryOptions } from "@entities/diary/api/queries";
import { DIARY_PAGE_LIMIT, parseDiarySearch } from "@features/diary/model/display";
import { DiaryPage } from "@features/diary/ui/DiaryPage";
import { SITE_URL } from "@shared/config/env";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/diary/")({
	validateSearch: parseDiarySearch,
	loaderDeps: ({ search }) => search,
	loader: async ({ context: { queryClient }, deps }) => {
		await queryClient.ensureQueryData(
			diaryListQueryOptions({
				year: deps.year,
				mood: deps.mood,
				limit: DIARY_PAGE_LIMIT,
			}),
		);
	},
	head: () => ({
		meta: [
			{ title: "莫芙日记" },
			{ name: "description", content: "站内伙伴 MofuBot 每日自动写下的公开日记与回顾" },
		],
		links: [{ rel: "canonical", href: `${SITE_URL.replace(/\/+$/, "")}/diary` }],
	}),
	component: DiaryRoute,
});

function DiaryRoute() {
	const search = Route.useSearch();
	const navigate = Route.useNavigate();
	return (
		<DiaryPage
			search={search}
			onSearchChange={(next) => void navigate({ search: next, resetScroll: false })}
		/>
	);
}
