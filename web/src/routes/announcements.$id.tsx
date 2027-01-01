import { AnnouncementArticle } from "@features/announcement/ui/AnnouncementArticle";
import { statusOf } from "@features/lab/announcement/model/event";
import { useAnnouncement } from "@features/settings/api/queries";
import { ApiError } from "@shared/api/error";
import { LakeNotice, LakePage, LakeRetry, Shimmer } from "@shared/ui/lake-page";
import { createFileRoute, Link } from "@tanstack/react-router";
import { WaterButton } from "@violet/ui";

export const Route = createFileRoute("/announcements/$id")({
	head: () => ({ meta: [{ title: "公告" }] }),
	component: AnnouncementRoute,
});

/** 一条公告。撤掉的和没取到的分开说：前者只能回首页，后者可以再试。 */
function AnnouncementRoute() {
	const { id } = Route.useParams();
	const { data, error, isPending, isFetching, refetch } = useAnnouncement(id);
	if (data)
		return (
			<LakePage>
				<AnnouncementArticle key={id} announcement={data} status={statusOf(data)} />
			</LakePage>
		);
	if (isPending)
		return (
			<LakePage aria-busy="true">
				<Shimmer className="mx-auto mt-13 h-105 max-w-190 rounded-[48px]" />
			</LakePage>
		);
	return (
		<LakePage>
			{error instanceof ApiError && error.status === 404 ? (
				<LakeNotice
					title="没有这条公告"
					description="可能已经撤掉了。"
					action={
						<WaterButton asChild>
							<Link to="/">回首页</Link>
						</WaterButton>
					}
				/>
			) : (
				<LakeRetry
					title="公告没加载出来"
					description="可能是网断了一下。"
					retrying={isFetching}
					onRetry={() => void refetch()}
				/>
			)}
		</LakePage>
	);
}
