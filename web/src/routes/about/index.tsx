import { siteIdentityQueryOptions } from "@entities/site-identity/api/queries";
import { gardenGrowthQueryOptions } from "@features/about/api/growth";
import { AboutPage } from "@features/about/ui/AboutPage";
import { AboutPageError, AboutPageSkeleton } from "@features/about/ui/AboutPageSkeleton";
import { settingsKeys } from "@features/settings/api/keys";
import { fetchSettings, useSettings } from "@features/settings/api/queries";
import { createFileRoute } from "@tanstack/react-router";

interface AboutSearch {
	growth?: string;
}

function AboutRoute() {
	const { data: settings, isLoading, isFetching, refetch } = useSettings();
	const { growth } = Route.useSearch();
	if (isLoading) return <AboutPageSkeleton />;
	if (!settings) return <AboutPageError isRetrying={isFetching} onRetry={() => void refetch()} />;
	return <AboutPage settings={settings} requestedDate={growth} />;
}

export const Route = createFileRoute("/about/")({
	validateSearch: (search: Record<string, unknown>): AboutSearch =>
		typeof search.growth === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.growth)
			? { growth: search.growth }
			: {},
	loader: async ({ context }) => {
		await Promise.all([
			context.queryClient.ensureQueryData({
				queryKey: settingsKeys.public(),
				queryFn: fetchSettings,
			}),
			context.queryClient.prefetchQuery(siteIdentityQueryOptions()),
			context.queryClient.prefetchQuery(gardenGrowthQueryOptions()),
		]);
	},
	head: () => ({
		meta: [
			{ title: "关于" },
			{
				name: "description",
				content: "关于 xunrua、Violet，以及写代码和写字这两件长期的事。",
			},
		],
	}),
	component: AboutRoute,
});
