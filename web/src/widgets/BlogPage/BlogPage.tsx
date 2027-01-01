import { useArchiveYears } from "@features/archive/api/queries";
import { usePostTags } from "@features/posts/api/queries";
import { LakeHead, LakePage } from "@shared/ui/lake-page";
import { Link } from "@tanstack/react-router";
import {
	Button,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	WaterSegmentLinks,
} from "@violet/ui";
import type { ReactNode } from "react";
import { type BlogListQuery, usePostList, useSeriesList } from "./lib/queries";
import { BLOG_VIEW_PATHS, type BlogSearch, type BlogView } from "./lib/search";

/** 视图与筛选始终来自路由，组件不保存第二份选择状态。 */
export interface BlogPageProps {
	view: BlogView;
	search: BlogSearch;
	/** 每页文章数。还没从站点配置里取到时省略，先不写篇数。 */
	limit?: number;
	children: ReactNode;
	/** 由路由写入浏览历史；筛选和视图变化时调用方重置页码。 */
	onSearchChange: (search: BlogSearch) => void;
}

const VIEWS: { value: BlogView; label: string }[] = [
	{ value: "posts", label: "文章" },
	{ value: "series", label: "系列" },
	{ value: "archive", label: "归档" },
];

const SOURCES = [
	{ value: "all", label: "全部来源" },
	{ value: "original", label: "原创" },
	{ value: "repost", label: "转载" },
] as const;

/** 标题下面那一句：文章和系列是总数，归档是从什么时候开始的。没取到时为空串。 */
function useDetail(view: BlogView, query: BlogListQuery, tagName?: string) {
	const posts = usePostList(query, view === "posts" && query.limit > 0);
	const series = useSeriesList(query, view === "series");
	const archive = useArchiveYears({ tag: query.tag }, view === "archive");
	const tagged = tagName ? `带“${tagName}”的 ` : "";
	if (view === "archive") {
		const months = archive.data?.months ?? [];
		const first = months.at(-1);
		if (!first) return "";
		if (!tagName) return `${first.year} 年 ${first.month} 月到现在`;
		return `${tagged}${months.reduce((sum, { count }) => sum + count, 0)} 篇`;
	}
	if (view === "posts") {
		const total = posts.data?.pagination.total;
		return total === undefined ? "" : `${tagged}${total} 篇`;
	}
	const total = series.data?.pagination.total;
	if (total === undefined) return "";
	return query.tag || query.source ? `${total} 个系列里有对得上的文章` : `${total} 个系列`;
}

/** 博客三个浏览视图共用的页头，下面的内容由子路由给。 */
export function BlogPage({ view, search, limit, children, onSearchChange }: BlogPageProps) {
	const tags = usePostTags({ source: search.source });
	const tagOptions = tags.data ?? [];
	const tag = tagOptions.find(({ slug }) => slug === search.tag);
	const archive = view === "archive";
	const years = useArchiveYears({ tag: search.tag }, archive).data?.years ?? [];
	const detail = useDetail(
		view,
		{ ...search, page: search.page ?? 1, limit: limit ?? 0 },
		tag?.name ?? search.tag,
	);
	return (
		<LakePage>
			<LakeHead title="文章" detail={detail}>
				{archive ? (
					// 宽屏有右边的月份，不再放一份
					<Select
						value=""
						onValueChange={(year) => {
							if (year) window.location.hash = `year-${year}`;
						}}
						disabled={!years.length}
					>
						<SelectTrigger
							aria-label="归档年份"
							className="lake-pick min-[900px]:hidden"
						>
							<SelectValue placeholder="跳到年份" />
						</SelectTrigger>
						<SelectContent className="lake-pick-panel">
							{years.map((year) => (
								<SelectItem key={year} value={String(year)}>
									{year}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				) : (
					<Select
						value={search.source ?? "all"}
						onValueChange={(source) =>
							onSearchChange({
								...search,
								source:
									source === "original" || source === "repost"
										? source
										: undefined,
								page: undefined,
							})
						}
					>
						<SelectTrigger aria-label="文章来源" className="lake-pick">
							<SelectValue />
						</SelectTrigger>
						<SelectContent className="lake-pick-panel">
							{SOURCES.map(({ value, label }) => (
								<SelectItem key={value} value={value}>
									{label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				)}
				<Select
					value={search.tag ?? ""}
					onValueChange={(next) =>
						onSearchChange({ ...search, tag: next || undefined, page: undefined })
					}
					disabled={tags.isLoading || tags.isError}
				>
					<SelectTrigger aria-label="文章标签" className="lake-pick max-w-60">
						<SelectValue placeholder={tags.isError ? "标签没加载出来" : "全部标签"} />
					</SelectTrigger>
					<SelectContent className="lake-pick-panel lake-pick-panel--spread">
						<SelectItem value="">全部标签</SelectItem>
						{search.tag && !tag ? (
							<SelectItem value={search.tag}>{search.tag}</SelectItem>
						) : null}
						{tagOptions.map(({ slug, name, count }) => (
							<SelectItem key={slug} value={slug} textValue={name} meta={count}>
								{name}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				<WaterSegmentLinks
					track
					label="博客视图"
					value={view}
					segments={VIEWS}
					renderLink={(value, props) => (
						<Link
							key={value}
							to={BLOG_VIEW_PATHS[value]}
							search={{
								...search,
								source: value === "archive" ? undefined : search.source,
								page: undefined,
							}}
							activeOptions={{ exact: true, includeSearch: true }}
							resetScroll={false}
							{...props}
						/>
					)}
				/>
				{tags.isError ? (
					<p className="flex w-full items-center gap-2 text-muted-foreground max-[1080px]:justify-start min-[1081px]:justify-end">
						标签没加载出来。
						<Button variant="link" size="sm" onClick={() => void tags.refetch()}>
							再试一次
						</Button>
					</p>
				) : null}
			</LakeHead>
			{children}
		</LakePage>
	);
}
