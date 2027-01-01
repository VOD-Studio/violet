import { ArchiveBrowse } from "@features/archive/ui/ArchiveBrowse";
import { PostRacks } from "@features/posts/ui/PostRacks";
import { SeriesShelf } from "@features/series/ui/SeriesShelf";
import { LakeNotice, LakeRetry, Shimmer } from "@shared/ui/lake-page";
import { Pagination, WaterButton } from "@violet/ui";
import { usePostList, useSeriesList } from "./lib/queries";
import type { BlogSearch, BlogView } from "./lib/search";

/** 当前视图的结果；筛选状态由持续挂载的外层路由持有。 */
export interface BlogResultsProps {
	view: BlogView;
	search: BlogSearch;
	/** 站点配置中的每页文章数，系列使用独立的书架页尺寸。 */
	limit: number;
	/** 完整替换 URL 查询状态，未传字段会清除，不按增量合并。 */
	onSearchChange: (search: BlogSearch) => void;
}

/** 内容还没到时的占位，上面的标题和筛选一直能用。 */
export function BlogPending() {
	return (
		<div role="status" aria-label="正在加载内容" aria-busy="true" className="space-y-17.5">
			<div className="flex items-end justify-between gap-8">
				<Shimmer className="h-100 w-[58%] max-[899px]:h-50 max-[899px]:w-full" />
				<Shimmer className="h-75 w-[36%] max-[899px]:hidden" />
			</div>
			<div className="flex items-end justify-between gap-8">
				<Shimmer className="h-58 w-[31%] max-[899px]:h-50 max-[899px]:w-full" />
				<Shimmer className="h-65 w-[31%] max-[899px]:hidden" />
				<Shimmer className="h-53 w-[31%] max-[899px]:hidden" />
			</div>
		</div>
	);
}

/** 使用路由预取的查询缓存，视图变化不重建外层的页头。 */
export function BlogResults({ view, search, limit, onSearchChange }: BlogResultsProps) {
	const page = search.page ?? 1;
	const query = { ...search, page, limit };
	const posts = usePostList(query, view === "posts");
	const series = useSeriesList(query, view === "series");
	const selected = view === "series" ? series : posts;
	const { data } = selected;

	if (view === "archive") {
		return (
			<ArchiveBrowse
				filter={{ tag: search.tag, source: search.source }}
				onClearFilter={() => onSearchChange({})}
			/>
		);
	}
	if (selected.isError && !data) {
		return <LakeRetry retrying={selected.isFetching} onRetry={() => void selected.refetch()} />;
	}
	if (!data) return <BlogPending />;
	if (data.data.length === 0) {
		if (page > 1) {
			return (
				<LakeNotice
					title="这一页没有内容"
					description="可以回到第一页接着看。"
					action={
						<WaterButton onClick={() => onSearchChange({ ...search, page: undefined })}>
							回到第一页
						</WaterButton>
					}
				/>
			);
		}
		return search.tag || search.source ? (
			<LakeNotice
				title="没有对得上的"
				description="换个标签或来源试试。"
				action={<WaterButton onClick={() => onSearchChange({})}>清掉筛选</WaterButton>}
			/>
		) : (
			<LakeNotice
				title={view === "series" ? "还没有系列" : "还没有文章"}
				description="发布以后会出现在这里。"
			/>
		);
	}
	return (
		<>
			{view === "series" ? (
				<SeriesShelf books={series.data?.data ?? []} />
			) : (
				<PostRacks posts={posts.data?.data ?? []} lead={page === 1} />
			)}
			<Pagination
				className="mt-6"
				page={page}
				totalPages={data.pagination.total_pages ?? 1}
				onPageChange={(next) =>
					onSearchChange({ ...search, page: next === 1 ? undefined : next })
				}
			/>
		</>
	);
}
