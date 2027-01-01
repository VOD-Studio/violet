import { publicActivityOptions, publicProfileOptions } from "@features/profile/api/public-profile";
import { parseProfileSearch, visibleProfileTabs } from "@features/profile/model/public-profile";
import { PublicProfilePage } from "@features/profile/ui/PublicProfilePage";
import { ApiError } from "@shared/api/error";
import { LakeNotice, LakePage } from "@shared/ui/lake-page";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { WaterButton } from "@violet/ui";

function UserPublicProfilePage() {
	const { username } = Route.useParams();
	const search = Route.useSearch();
	const initial = Route.useLoaderData();
	const profileQuery = useQuery(publicProfileOptions(username));
	const profile = profileQuery.data ?? initial.profile;
	// 本人关闭了某类展示后，旧链接上的页签回到全部动态；游标绑定页签，回退时一并丢掉。
	const tab = search.tab && visibleProfileTabs(profile).includes(search.tab) ? search.tab : "all";
	const cursor = tab === (search.tab ?? "all") ? search.cursor : undefined;
	const activityQuery = useQuery(publicActivityOptions(username, tab, cursor));
	const page = activityQuery.data ?? initial.page;
	if (profileQuery.error instanceof ApiError && profileQuery.error.status === 404)
		return <NoSuchUser />;
	return (
		<PublicProfilePage
			profile={profile}
			tab={tab}
			cursor={cursor}
			items={page.data}
			nextCursor={page.pagination.next_cursor}
			failed={activityQuery.isError}
			retrying={activityQuery.isFetching}
			onRetry={() => void activityQuery.refetch()}
		/>
	);
}

function NoSuchUser() {
	return (
		<LakePage>
			<LakeNotice
				title="没有这个人"
				description="名字可能写错了，也可能已经注销了。"
				action={
					<WaterButton asChild>
						<Link to="/">回首页</Link>
					</WaterButton>
				}
			/>
		</LakePage>
	);
}

export const Route = createFileRoute("/users/$username/")({
	validateSearch: parseProfileSearch,
	loaderDeps: ({ search }) => ({ tab: search.tab ?? "all", cursor: search.cursor }),
	loader: async ({ context, params, deps }) => {
		try {
			const [profile, page] = await Promise.all([
				context.queryClient.ensureQueryData(publicProfileOptions(params.username)),
				context.queryClient.ensureQueryData(
					publicActivityOptions(params.username, deps.tab, deps.cursor),
				),
			]);
			// 请求的页签已被本人隐藏时，首屏与组件一样回到全部动态的第一页。
			if (!visibleProfileTabs(profile).includes(deps.tab)) {
				const fallback = await context.queryClient.ensureQueryData(
					publicActivityOptions(params.username, "all", undefined),
				);
				return { profile, page: fallback };
			}
			return { profile, page };
		} catch (error) {
			if (error instanceof ApiError && error.status === 404) throw notFound();
			throw error;
		}
	},
	head: ({ loaderData, params }) => ({
		meta: [
			{ title: `${loaderData?.profile.display_name || params.username} 的个人主页` },
			{
				name: "description",
				content: loaderData?.profile.bio || `${params.username} 的个人主页`,
			},
		],
	}),
	notFoundComponent: NoSuchUser,
	component: UserPublicProfilePage,
});
