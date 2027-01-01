import { fetchSeriesBySlug, seriesKeys, useSeriesDetail } from "@features/series/api";
import type { SeriesDetail } from "@features/series/model/types";
import { SeriesDetailBody } from "@features/series/ui/SeriesDetailBody";
import { ApiError } from "@shared/api/error";
import { SITE_URL } from "@shared/config/env";
import { LakeNotice, LakePage, LakeRetry, Shimmer } from "@shared/ui/lake-page";
import { createFileRoute, Link, notFound, useRouter } from "@tanstack/react-router";
import { WaterButton } from "@violet/ui";

function SeriesPending() {
	return (
		<LakePage>
			<div role="status" aria-label="正在加载系列" aria-busy="true">
				<Shimmer className="mb-7 h-10.5 w-32 rounded-full" />
				<div className="flex items-end gap-15 max-[899px]:flex-col-reverse max-[899px]:items-start">
					<Shimmer className="h-84 w-58 rounded-md" />
					<Shimmer className="h-43 w-[46%] max-[899px]:w-full" />
				</div>
				<Shimmer className="mt-20 h-80 w-full rounded-[44px]" />
			</div>
		</LakePage>
	);
}

function SeriesMissing() {
	return (
		<LakePage>
			<LakeNotice
				title="没有这个系列"
				description="可能还没发布，也可能已经拿掉了。"
				action={
					<WaterButton asChild>
						<Link to="/blog/series">看全部系列</Link>
					</WaterButton>
				}
			/>
		</LakePage>
	);
}

function SeriesError() {
	const router = useRouter();
	return (
		<LakePage>
			<LakeRetry
				description="可能是网断了一下，这个地址还在。"
				onRetry={() => void router.invalidate()}
			/>
		</LakePage>
	);
}

function SeriesDetailPage() {
	const { slug } = Route.useParams();
	const { data: detail, isPending, error } = useSeriesDetail(slug);
	if (isPending) return <SeriesPending />;
	if (!detail) throw error ?? notFound();
	return (
		<LakePage>
			<SeriesDetailBody key={detail.slug} detail={detail} />
		</LakePage>
	);
}

export const Route = createFileRoute("/blog/series/$slug")({
	loader: ({ context, params }) =>
		context.queryClient
			.ensureQueryData({
				queryKey: seriesKeys.detail(params.slug),
				queryFn: () => fetchSeriesBySlug(params.slug),
			})
			.catch((error: unknown) => {
				if (error instanceof ApiError && error.status === 404) throw notFound();
				throw error;
			}),
	staticData: { navTitle: (detail: SeriesDetail | undefined) => detail?.title },
	head: ({ params, loaderData }) => ({
		meta: [{ title: loaderData?.title ? `${loaderData.title} · 系列` : "系列" }],
		links: [
			{
				rel: "canonical",
				href: `${SITE_URL.replace(/\/+$/, "")}/blog/series/${encodeURIComponent(params.slug)}`,
			},
		],
	}),
	component: SeriesDetailPage,
	pendingComponent: SeriesPending,
	notFoundComponent: SeriesMissing,
	errorComponent: SeriesError,
});
