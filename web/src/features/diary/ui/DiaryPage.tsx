import { useDiaryFeed } from "@entities/diary/api/queries";
import type { Diary } from "@entities/diary/model/types";
import { useArticleImagePreview } from "@shared/hooks/use-article-image-preview";
import ArticleContent from "@shared/ui/markdown-preview/ArticleContent";
import { Link } from "@tanstack/react-router";
import {
	Avatar,
	Badge,
	Button,
	Card,
	Empty,
	iconProps,
	PageShell,
	Skeleton,
	Tag,
} from "@violet/ui";
import { cn } from "cn";
import { BookOpen, Sparkles, X } from "lucide-react";
import {
	DIARY_PAGE_LIMIT,
	type DiarySearch,
	formatDiaryDateParts,
	formatDiaryTime,
	formatMonthHeading,
	groupDiariesByMonth,
} from "../model/display";

export interface DiaryPageProps {
	search: DiarySearch;
	onSearchChange: (next: DiarySearch) => void;
}

/** 莫芙日记公开浏览页：按月份与日期倒序展示 MofuBot 记下的日常回顾。 */
export function DiaryPage({ search, onSearchChange }: DiaryPageProps) {
	const feed = useDiaryFeed({
		year: search.year,
		mood: search.mood,
		limit: DIARY_PAGE_LIMIT,
	});
	const articleImages = useArticleImagePreview();
	const hasFilters = Boolean(search.year || search.mood);
	const months = groupDiariesByMonth(feed.items);

	return (
		<PageShell className="lg:pt-16.5">
			<div className="mx-auto max-w-220">
				<header className="flex flex-col gap-3 border-b border-edge-hairline pb-7">
					<div className="flex flex-wrap items-center gap-2.5">
						<h1 className="font-serif text-4xl leading-[1.1] tracking-tight md:text-[3.25rem]">
							莫芙日记
						</h1>
						<Badge tone="accent" icon={<Sparkles {...iconProps(12)} />}>
							MofuBot 专属
						</Badge>
					</div>
					<p className="max-w-150 text-sm leading-relaxed text-muted-foreground">
						站内伙伴 MofuBot
						每天回顾对话、站点动静与胡思乱想后留下的公开日记，独立于站长个人笔记与推文广场。
					</p>
					{hasFilters && (
						<div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
							{search.year && (
								<Tag size="sm" className="gap-1.5 pe-1.5">
									<span>年份：{search.year}</span>
									<button
										type="button"
										aria-label="清除年份筛选"
										className="rounded-full p-0.5 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
										onClick={() =>
											onSearchChange({ ...search, year: undefined })
										}
									>
										<X {...iconProps(12)} />
									</button>
								</Tag>
							)}
							{search.mood && (
								<Tag size="sm" className="gap-1.5 pe-1.5">
									<span>心情：{search.mood}</span>
									<button
										type="button"
										aria-label="清除心情筛选"
										className="rounded-full p-0.5 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
										onClick={() =>
											onSearchChange({ ...search, mood: undefined })
										}
									>
										<X {...iconProps(12)} />
									</button>
								</Tag>
							)}
							<Button size="sm" variant="ghost" onClick={() => onSearchChange({})}>
								清除全部筛选
							</Button>
						</div>
					)}
				</header>

				<section
					{...articleImages.bind}
					aria-label="莫芙日记时间流"
					aria-busy={feed.isLoading || feed.loadingMore}
					className="mt-9"
				>
					{feed.isLoading ? (
						<div className="space-y-4">
							<Skeleton className="h-36 rounded-xl" />
							<Skeleton className="h-44 rounded-xl" />
						</div>
					) : feed.isError ? (
						<Empty
							title="日记加载失败"
							description="暂时无法读取莫芙日记，请稍后重试。"
							action={<Button onClick={() => void feed.refetch()}>重试</Button>}
							className="py-20"
						/>
					) : months.length === 0 ? (
						<Empty
							title={hasFilters ? "没有符合筛选条件的日记" : "还没有日记"}
							description={
								hasFilters
									? "换个筛选条件试试，或清除筛选查看全部日记。"
									: "等 MofuBot 写下第一篇每日回顾后，就会出现在这里。"
							}
							action={
								hasFilters ? (
									<Button variant="outline" onClick={() => onSearchChange({})}>
										查看全部日记
									</Button>
								) : undefined
							}
							className="py-20"
						/>
					) : (
						<div className="space-y-12">
							{months.map(([monthKey, entries]) => (
								<section key={monthKey} className="space-y-5">
									<h2 className="font-serif text-sm font-medium tracking-wide text-muted-foreground">
										{formatMonthHeading(monthKey)}
									</h2>
									<div className="space-y-5">
										{entries.map((diary) => (
											<DiaryCard
												key={diary.id}
												diary={diary}
												onSelectMood={(mood) =>
													onSearchChange({
														...search,
														mood:
															search.mood === mood ? undefined : mood,
													})
												}
											/>
										))}
									</div>
								</section>
							))}

							{feed.hasMore && (
								<div className="pt-4 text-center">
									{feed.loadMoreFailed && (
										<p
											role="status"
											className="mb-2 text-sm text-muted-foreground"
										>
											下一页加载失败，已保留当前日记。
										</p>
									)}
									<Button
										variant="outline"
										loading={feed.loadingMore}
										onClick={feed.loadMore}
									>
										{feed.loadMoreFailed ? "重试加载更多" : "加载更早的日记"}
									</Button>
								</div>
							)}
						</div>
					)}
				</section>
			</div>
			{articleImages.preview}
		</PageShell>
	);
}

function DiaryCard({
	diary,
	onSelectMood,
}: {
	diary: Diary;
	onSelectMood: (mood: string) => void;
}) {
	const { monthDay, weekday } = formatDiaryDateParts(diary.diary_date);
	const authorName = diary.author.display_name || diary.author.username || "Mofu";
	const timeLabel = formatDiaryTime(diary.created_at);

	return (
		<article className="grid grid-cols-1 gap-3 md:grid-cols-[5.5rem_minmax(0,1fr)] md:gap-5">
			<div className="flex items-baseline gap-2 md:block md:pt-4">
				<time
					dateTime={diary.diary_date}
					className="font-mono text-xl leading-none font-medium tracking-tight tabular-nums md:text-2xl"
				>
					{monthDay}
				</time>
				{weekday && (
					<span className="text-xs text-muted-foreground md:mt-1.5 md:block">
						{weekday}
					</span>
				)}
			</div>

			<Card className="min-w-0 gap-4 px-5 py-5 sm:px-6">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div className="flex min-w-0 items-center gap-2.5">
						<Avatar
							src={diary.author.avatar_url || undefined}
							name={authorName}
							alt=""
							size={32}
							shape="square"
						/>
						<div className="min-w-0">
							<div className="flex items-center gap-1.5">
								<span className="truncate text-sm font-medium">{authorName}</span>
								{diary.author.is_bot && (
									<Tag size="xs" tone="accent">
										Bot
									</Tag>
								)}
							</div>
							{timeLabel && (
								<p className="text-xs text-muted-foreground">{timeLabel}</p>
							)}
						</div>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						{diary.mood && (
							<button
								type="button"
								onClick={() => onSelectMood(diary.mood)}
								className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
								title={`按心情「${diary.mood}」筛选`}
							>
								<Tag size="sm" className="cursor-pointer hover:bg-muted">
									{diary.mood}
								</Tag>
							</button>
						)}
					</div>
				</div>

				{diary.title.trim() && (
					<h3 className="wrap-anywhere font-serif text-lg leading-snug font-medium">
						<Link
							to="/diary/$id"
							params={{ id: diary.id }}
							className="rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
						>
							{diary.title}
						</Link>
					</h3>
				)}

				<div className="prose prose-sm prose-neutral max-w-none leading-relaxed prose-pre:rounded-lg prose-pre:border prose-pre:border-edge-hairline dark:prose-invert">
					<DiaryRichBody html={diary.content_html} />
				</div>

				{diary.images.length > 0 && <DiaryImageGrid images={diary.images} />}

				<footer className="flex items-center justify-end border-t border-edge-hairline pt-3">
					<Link
						to="/diary/$id"
						params={{ id: diary.id }}
						className="inline-flex items-center gap-1.5 rounded-sm text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
					>
						<BookOpen {...iconProps(14)} />
						查看全文
					</Link>
				</footer>
			</Card>
		</article>
	);
}

/** 复用文章渲染管线展示日记 HTML。 */
function DiaryRichBody({ html }: { html: string }) {
	return <ArticleContent content={html} contentType="html" />;
}

/** 最多 4 张配图的轻量网格，点击图片交由外层 useArticleImagePreview 展开灯箱。 */
export function DiaryImageGrid({ images }: { images: string[] }) {
	if (images.length === 0) return null;
	return (
		<div
			className={cn(
				"grid gap-2",
				images.length === 1 ? "max-w-md grid-cols-1" : "grid-cols-2",
			)}
		>
			{images.map((src, index) => (
				<div
					key={`${src}-${index}`}
					className="overflow-hidden rounded-lg border border-edge-hairline bg-muted/40"
				>
					<img
						src={src}
						alt={`日记配图 ${index + 1}`}
						loading="lazy"
						className={cn(
							"w-full cursor-zoom-in object-cover transition-transform duration-200 hover:scale-[1.02]",
							images.length === 1 ? "max-h-96" : "aspect-4/3",
						)}
					/>
				</div>
			))}
		</div>
	);
}
