import { useMe } from "@features/auth/api/queries";
import { fetchFriendLinkPage } from "@features/friend-links/api/client";
import { friendLinkPublicKeys } from "@features/friend-links/api/keys";
import { useFriendLinkPage } from "@features/friend-links/api/queries";
import { ExchangeSection } from "@features/friend-links/ui/ExchangeSection";
import { FriendGrid } from "@features/friend-links/ui/FriendGrid";
import { FriendsSkeleton } from "@features/friend-links/ui/FriendsSkeleton";
import { settingsKeys } from "@features/settings/api/keys";
import { fetchSettings, useSettings } from "@features/settings/api/queries";
import { LakeHead, LakeNotice, LakePage, LakeRetry } from "@shared/ui/lake-page";
import { createFileRoute } from "@tanstack/react-router";
import { Pagination, WaterButton } from "@violet/ui";

const PAGE_SIZE = 9;

function FriendsPage() {
	const { page, sort } = Route.useSearch();
	const navigate = Route.useNavigate();
	const { data, isLoading, isFetching, error, refetch } = useFriendLinkPage({
		page,
		sort,
		limit: PAGE_SIZE,
	});
	const { data: settings, error: settingsError } = useSettings();
	const { data: user } = useMe({ enabled: true });
	const links = data?.data ?? [];
	const total = data?.pagination.total ?? 0;
	const order = sort === "manual" ? "按我排的先后" : "刚写了新东西的在前面";

	let list = <FriendGrid links={links} few={total < 3} />;
	if (isLoading) list = <FriendsSkeleton />;
	else if (error)
		list = (
			<LakeRetry
				title="朋友们没加载出来"
				retrying={isFetching}
				onRetry={() => void refetch()}
			/>
		);
	else if (links.length === 0)
		list = total ? (
			<LakeNotice
				title="这一页没有朋友"
				action={
					<WaterButton onClick={() => void navigate({ search: { page: 1, sort } })}>
						回第一页
					</WaterButton>
				}
			/>
		) : (
			<LakeNotice title="这里还没有朋友" description="第一个位置留着。" />
		);

	return (
		<LakePage>
			<LakeHead
				inline
				title="友链"
				detail={total ? `${total} 位朋友${total > 1 ? `，${order}` : ""}` : ""}
			>
				<WaterButton asChild>
					<a href="#apply">申请友链</a>
				</WaterButton>
			</LakeHead>
			<section aria-label="公开友链">
				{list}
				<Pagination
					className="mt-10"
					aria-label="友链分页"
					page={page}
					totalPages={data?.pagination.total_pages ?? 0}
					onPageChange={(next) => void navigate({ search: { page: next, sort } })}
				/>
			</section>
			<ExchangeSection
				settings={settings}
				settingsFailed={!!settingsError}
				applicant={
					user
						? { username: user.username, avatar: user.avatar_url || undefined }
						: undefined
				}
			/>
		</LakePage>
	);
}

export const Route = createFileRoute("/friends")({
	validateSearch: (search: Record<string, unknown>) => {
		const value = Number(search.page);
		return {
			page: Number.isSafeInteger(value) && value > 0 ? value : 1,
			sort: search.sort === "manual" ? ("manual" as const) : ("updated" as const),
		};
	},
	loaderDeps: ({ search }) => ({ page: search.page, sort: search.sort }),
	loader: async ({ context, deps }) => {
		const query = { ...deps, limit: PAGE_SIZE };
		await Promise.allSettled([
			context.queryClient.ensureQueryData({
				queryKey: friendLinkPublicKeys.list(query),
				queryFn: () => fetchFriendLinkPage(query),
			}),
			context.queryClient.ensureQueryData({
				queryKey: settingsKeys.public(),
				queryFn: fetchSettings,
			}),
		]);
	},
	component: FriendsPage,
});
