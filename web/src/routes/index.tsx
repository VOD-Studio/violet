import { settingsOptions } from "@features/settings/api/queries";
import { timelineOptions } from "@features/tweets/api/queries";
import { SITE_URL } from "@shared/config/env";
import { getForwardedCookie } from "@shared/server/cookies";
import { settlePrefetches } from "@shared/server/prefetch";
import { useAppearanceFade } from "@shared/ui/appearance-transition";
import { LakeBackground, WaterStageProvider } from "@shared/ui/water-stage";
import { createFileRoute } from "@tanstack/react-router";
import { createServerOnlyFn } from "@tanstack/react-start";
import { LakeFooter } from "@widgets/Footer/LakeFooter/LakeFooter";
import { LakeBar } from "@widgets/Header/LakeBar/LakeBar";
import {
	homeGalleriesOptions,
	homePostsOptions,
	homeSeriesOptions,
	TWEET_COUNT,
} from "@widgets/Home/api/queries";
import { Home } from "@widgets/Home/Home";
import { useRef } from "react";

/** 文章以外的几块最多让首帧等多久，单位毫秒。 */
const SECTION_WAIT = 1000;

const requestCookie = createServerOnlyFn(() => getForwardedCookie());

function HomePage() {
	const { auth } = Route.useRouteContext();
	const footerRef = useRef<HTMLElement>(null);
	useAppearanceFade();
	return (
		<WaterStageProvider>
			<LakeBackground coverRef={footerRef} />
			<LakeBar isAuthenticated={auth.isAuthenticated} />
			<Home />
			<LakeFooter ref={footerRef} />
		</WaterStageProvider>
	);
}

export const Route = createFileRoute("/")({
	loader: async ({ context: { queryClient } }) => {
		const server = typeof window === "undefined";
		const posts = queryClient.prefetchQuery(homePostsOptions());
		const sections = [
			queryClient.prefetchInfiniteQuery(
				timelineOptions("latest", TWEET_COUNT, server ? requestCookie() : undefined),
			),
			queryClient.prefetchQuery(homeSeriesOptions()),
			queryClient.prefetchQuery(homeGalleriesOptions()),
			queryClient.prefetchQuery(settingsOptions()),
		];
		// 站内跳转不等数据，各块自己显示加载中；某一块没读到也只影响它自己
		if (server) await settlePrefetches(queryClient, posts, sections, SECTION_WAIT);
	},
	head: () => ({
		meta: [
			{ title: "Violet — 个人创作与读者社区" },
			{
				name: "description",
				content: "文章、系列、笔记、图集与推文组成的个人创作和读者社区。",
			},
		],
		links: [{ rel: "canonical", href: SITE_URL }],
	}),
	component: HomePage,
});
