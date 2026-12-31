import { diaryDetailQueryOptions } from "@entities/diary/api/queries";
import type { Diary } from "@entities/diary/model/types";
import { diaryDisplayTitle, diaryExcerpt, diaryUrl } from "@features/diary/model/display";
import { DiaryDetailPage } from "@features/diary/ui/DiaryDetailPage";
import { ApiError } from "@shared/api/error";
import { createFileRoute, notFound } from "@tanstack/react-router";

export const Route = createFileRoute("/diary/$id")({
	staticData: { navTitle: (diary: Diary | null) => diary && diaryDisplayTitle(diary) },
	loader: async ({ context: { queryClient }, params }) => {
		try {
			return await queryClient.ensureQueryData(diaryDetailQueryOptions(params.id));
		} catch (error) {
			if (error instanceof ApiError && error.status === 404) throw notFound();
			throw error;
		}
	},
	head: ({ loaderData: diary }) => {
		if (!diary) return { meta: [] };
		const title = diaryDisplayTitle(diary);
		const description = diaryExcerpt(diary);
		const pageUrl = diaryUrl(diary.id);
		return {
			meta: [
				{ title },
				{ name: "description", content: description },
				{ property: "og:title", content: title },
				{ property: "og:description", content: description },
				{ property: "og:type", content: "article" },
				{ property: "og:url", content: pageUrl },
			],
			links: [{ rel: "canonical", href: pageUrl }],
		};
	},
	component: DiaryDetailRoute,
});

function DiaryDetailRoute() {
	const { id } = Route.useParams();
	return <DiaryDetailPage diaryId={id} />;
}
