import { useNoteSidebar, usePublishedNoteFeed } from "@entities/note/api/queries";
import {
	isQuickLikeNoteType,
	type NoteSidebarSummary,
	type PrimaryNoteType,
	type PublicNote,
} from "@entities/note/model/types";
import type { Tag as PublicTag } from "@entities/tag/model/types";
import { useTags } from "@features/tags/api/queries";
import { useArticleImagePreview } from "@shared/hooks/use-article-image-preview";
import ArticleContent from "@shared/ui/markdown-preview/ArticleContent";
import { Link } from "@tanstack/react-router";
import { Button, Card, Empty, iconProps, PageShell, SearchInput, Skeleton, Tag } from "@violet/ui";
import { cn } from "cn";
import { ArrowRight, BookMarked, SlidersHorizontal, X } from "lucide-react";
import { useState } from "react";
import {
	formatNoteDayHeading,
	formatNoteShortDate,
	groupPublishedNotesByDay,
	isLongQuickNote,
	journalClock,
	NOTES_PAGE_LIMIT,
	notePreview,
} from "../model/display";
import type { NotesSearch } from "../model/navigation";
import { NoteBadges, NotePitfallContent, NoteTags } from "./NoteJournalMeta";

const SIDEBAR_TYPES: {
	value: PrimaryNoteType | undefined;
	label: string;
	countKey: keyof NoteSidebarSummary["counts"];
}[] = [
	{ value: undefined, label: "全部", countKey: "all" },
	{ value: "quick", label: "随记", countKey: "quick" },
	{ value: "topic", label: "主题笔记", countKey: "topic" },
	{ value: "pitfall", label: "踩坑", countKey: "pitfall" },
];

/** 笔记列表从地址栏读取筛选，并将控件变更交给路由。 */
export interface NotesPageProps {
	search: NotesSearch;
	onSearchChange: (next: NotesSearch) => void;
}

/** 个人知识笔记空间：左侧粘性筛选侧栏（搜索、形态、笔记本、标签），右侧按日归档阅读流。 */
export function NotesPage({ search, onSearchChange }: NotesPageProps) {
	const feed = usePublishedNoteFeed({
		q: search.q,
		type: search.type,
		notebook_id: search.notebook_id,
		tag: search.tag,
		project_id: search.project_id,
		limit: NOTES_PAGE_LIMIT,
	});
	const { data: sidebar } = useNoteSidebar();
	const { data: allTags } = useTags();
	const articleImages = useArticleImagePreview();
	const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

	const tagCatalog: Pick<PublicTag, "name" | "slug">[] = sidebar?.tags.length
		? sidebar.tags
		: (allTags ?? []);
	const activeTagName = tagCatalog.find((tag) => tag.slug === search.tag)?.name ?? search.tag;
	const activeNotebook = sidebar?.notebooks.find((nb) => nb.id === search.notebook_id);
	const activeFilterCount = [
		search.q,
		search.type,
		search.notebook_id,
		search.tag,
		search.project_id,
	].filter(Boolean).length;

	const days = groupPublishedNotesByDay(feed.notes);

	return (
		<PageShell className="lg:pt-16.5">
			<div className="mx-auto max-w-280">
				<header className="flex flex-wrap items-end justify-between gap-4 border-b border-edge-hairline pb-6">
					<div>
						<h1 className="font-serif text-4xl leading-[1.1] tracking-tight md:text-[3.25rem]">
							笔记
						</h1>
						<p className="mt-2 text-sm text-muted-foreground">
							随记、主题笔记与踩坑沉淀；按形态、笔记本和标签随时回查。
						</p>
					</div>
					<Button
						size="sm"
						variant="outline"
						className="lg:hidden"
						leftIcon={<SlidersHorizontal {...iconProps(14)} />}
						onClick={() => setMobileFilterOpen((open) => !open)}
					>
						筛选笔记{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
					</Button>
				</header>

				<div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10">
					<aside
						aria-label="笔记筛选"
						className={cn(
							"space-y-7 lg:sticky lg:top-24 lg:block lg:self-start",
							mobileFilterOpen
								? "block rounded-xl border border-edge-hairline bg-card p-4 lg:border-0 lg:bg-transparent lg:p-0"
								: "hidden",
						)}
					>
						<NotesFilterSidebar
							search={search}
							sidebar={sidebar}
							onSearchChange={(next) => {
								onSearchChange(next);
								setMobileFilterOpen(false);
							}}
						/>
					</aside>

					<section
						{...articleImages.bind}
						aria-label="笔记时间流"
						aria-busy={feed.isLoading || feed.loadingMore}
						className="min-w-0"
					>
						{activeFilterCount > 0 && (
							<ActiveFiltersBar
								search={search}
								activeTagName={activeTagName}
								activeNotebookTitle={activeNotebook?.title}
								onSearchChange={onSearchChange}
							/>
						)}

						{feed.isLoading ? (
							<div className="space-y-4">
								<Skeleton className="h-32 rounded-xl" />
								<Skeleton className="h-40 rounded-xl" />
								<Skeleton className="h-28 rounded-xl" />
							</div>
						) : feed.isError ? (
							<Empty
								title="笔记加载失败"
								description="暂时无法读取笔记，请重试。"
								action={<Button onClick={() => void feed.refetch()}>重试</Button>}
								className="py-20"
							/>
						) : days.length === 0 && !feed.hasMore ? (
							<Empty
								title={
									activeFilterCount > 0 ? "没有符合筛选条件的笔记" : "暂无笔记"
								}
								description={
									activeFilterCount > 0
										? "试试清除部分筛选条件或更换关键词。"
										: "新的随记、主题笔记和踩坑记录会发布在这里。"
								}
								action={
									activeFilterCount > 0 ? (
										<Button
											variant="outline"
											onClick={() => onSearchChange({})}
										>
											清除全部筛选
										</Button>
									) : undefined
								}
								className="py-20"
							/>
						) : (
							<>
								<div className="space-y-10">
									{days.map(([day, dayNotes]) => (
										<DayGroup
											key={day}
											day={day}
											notes={dayNotes}
											catalog={tagCatalog}
											search={search}
										/>
									))}
								</div>

								{feed.hasMore && (
									<div className="mt-10 text-center">
										{feed.loadMoreFailed && (
											<p
												role="status"
												className="mb-2 text-sm text-muted-foreground"
											>
												下一页加载失败，已保留当前笔记。
											</p>
										)}
										<Button
											variant="outline"
											loading={feed.loadingMore}
											onClick={feed.loadMore}
										>
											{feed.loadMoreFailed ? "重试加载更多" : "加载更多"}
										</Button>
									</div>
								)}
							</>
						)}
					</section>
				</div>
			</div>
			{articleImages.preview}
		</PageShell>
	);
}

function NotesFilterSidebar({
	search,
	sidebar,
	onSearchChange,
}: {
	search: NotesSearch;
	sidebar: NoteSidebarSummary | undefined;
	onSearchChange: (next: NotesSearch) => void;
}) {
	return (
		<div className="space-y-7">
			<div>
				<SearchInput
					key={search.q ?? ""}
					controlSize="sm"
					aria-label="筛选笔记"
					placeholder="筛选笔记"
					defaultValue={search.q ?? ""}
					onSearch={(value) =>
						onSearchChange({
							...search,
							q: value.trim() || undefined,
						})
					}
				/>
			</div>

			<div className="space-y-1.5">
				<h2 className="px-2 text-xs font-medium tracking-wide text-muted-foreground">
					类型
				</h2>
				<ul className="space-y-0.5">
					{SIDEBAR_TYPES.map((item) => {
						const active = search.type === item.value;
						const count = sidebar?.counts[item.countKey];
						return (
							<li key={item.label}>
								<button
									type="button"
									aria-pressed={active}
									onClick={() => onSearchChange({ ...search, type: item.value })}
									className={cn(
										"flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
										active
											? "bg-muted font-medium text-foreground"
											: "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
									)}
								>
									<span>{item.label}</span>
									{count !== undefined && (
										<span className="font-mono text-xs tabular-nums">
											{count}
										</span>
									)}
								</button>
							</li>
						);
					})}
				</ul>
			</div>

			{sidebar && sidebar.notebooks.length > 0 && (
				<div className="space-y-1.5">
					<h2 className="px-2 text-xs font-medium tracking-wide text-muted-foreground">
						笔记本
					</h2>
					<ul className="space-y-0.5">
						{sidebar.notebooks.map((book) => {
							const active = search.notebook_id === book.id;
							return (
								<li key={book.id}>
									<Link
										to="/notes/book/$id"
										params={{ id: book.id }}
										className={cn(
											"flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
											active
												? "bg-muted font-medium text-foreground"
												: "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
										)}
									>
										<span className="flex min-w-0 items-center gap-2">
											<BookMarked {...iconProps(14, "shrink-0 opacity-75")} />
											<span className="truncate">{book.title}</span>
										</span>
										<span className="shrink-0 font-mono text-xs tabular-nums">
											{book.note_count}
										</span>
									</Link>
								</li>
							);
						})}
					</ul>
				</div>
			)}

			{sidebar && sidebar.tags.length > 0 && (
				<div className="space-y-2">
					<h2 className="px-2 text-xs font-medium tracking-wide text-muted-foreground">
						标签
					</h2>
					<div className="flex flex-wrap gap-1.5 px-1">
						{sidebar.tags.map((tag) => {
							const active = search.tag === tag.slug;
							return (
								<button
									key={tag.slug}
									type="button"
									aria-pressed={active}
									onClick={() =>
										onSearchChange({
											...search,
											tag: active ? undefined : tag.slug,
										})
									}
									className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
								>
									<Tag
										size="sm"
										tone={active ? "accent" : "neutral"}
										className="cursor-pointer font-mono"
									>
										<span>{tag.name}</span>
										<span className="ms-1 opacity-70 tabular-nums">
											{tag.count}
										</span>
									</Tag>
								</button>
							);
						})}
					</div>
				</div>
			)}
		</div>
	);
}

function ActiveFiltersBar({
	search,
	activeTagName,
	activeNotebookTitle,
	onSearchChange,
}: {
	search: NotesSearch;
	activeTagName?: string;
	activeNotebookTitle?: string;
	onSearchChange: (next: NotesSearch) => void;
}) {
	return (
		<div className="mb-6 flex flex-wrap items-center gap-2 text-sm">
			{search.q && (
				<Tag size="sm" className="gap-1.5 pe-1.5">
					<span className="wrap-anywhere">关键词：{search.q}</span>
					<button
						type="button"
						aria-label="清除关键词筛选"
						className="rounded-full p-0.5 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
						onClick={() => onSearchChange({ ...search, q: undefined })}
					>
						<X {...iconProps(12)} />
					</button>
				</Tag>
			)}
			{activeTagName && (
				<Tag size="sm" className="gap-1.5 pe-1.5">
					<span className="wrap-anywhere">标签：#{activeTagName}</span>
					<button
						type="button"
						aria-label="清除标签筛选"
						className="rounded-full p-0.5 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
						onClick={() => onSearchChange({ ...search, tag: undefined })}
					>
						<X {...iconProps(12)} />
					</button>
				</Tag>
			)}
			{search.notebook_id && (
				<Tag size="sm" className="gap-1.5 pe-1.5">
					<span>笔记本：{activeNotebookTitle ?? "已选笔记本"}</span>
					<button
						type="button"
						aria-label="清除笔记本筛选"
						className="rounded-full p-0.5 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
						onClick={() => onSearchChange({ ...search, notebook_id: undefined })}
					>
						<X {...iconProps(12)} />
					</button>
				</Tag>
			)}
			{search.project_id && (
				<Tag size="sm" className="gap-1.5 pe-1.5">
					<span>已按项目筛选</span>
					<button
						type="button"
						aria-label="清除项目筛选"
						className="rounded-full p-0.5 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
						onClick={() => onSearchChange({ ...search, project_id: undefined })}
					>
						<X {...iconProps(12)} />
					</button>
				</Tag>
			)}
			<Button size="sm" variant="ghost" onClick={() => onSearchChange({})}>
				清除全部
			</Button>
		</div>
	);
}

function DayGroup({
	day,
	notes,
	catalog,
	search,
}: {
	day: string;
	notes: PublicNote[];
	catalog: Pick<PublicTag, "name" | "slug">[];
	search: NotesSearch;
}) {
	const { monthDay, weekday, fullDate } = formatNoteDayHeading(day);
	return (
		<section className="grid grid-cols-1 gap-3 md:grid-cols-[5.5rem_minmax(0,1fr)] md:gap-5">
			<h2 className="md:pt-3.5">
				<time
					dateTime={day}
					title={fullDate}
					className="flex items-baseline gap-2 md:block"
				>
					<span className="sr-only">{fullDate}</span>
					<span
						aria-hidden="true"
						className="font-mono text-xl leading-none font-medium tracking-tight tabular-nums md:text-2xl"
					>
						{monthDay}
					</span>
					{weekday && (
						<span
							aria-hidden="true"
							className="text-xs text-muted-foreground md:mt-1.5 md:block"
						>
							{weekday}
						</span>
					)}
				</time>
			</h2>
			<div className="min-w-0 space-y-4">
				{notes.map((note) => (
					<NoteStreamCard key={note.id} note={note} catalog={catalog} search={search} />
				))}
			</div>
		</section>
	);
}

function NoteStreamCard({
	note,
	catalog,
	search,
}: {
	note: PublicNote;
	catalog: Pick<PublicTag, "name" | "slug">[];
	search: NotesSearch;
}) {
	if (note.type === "topic") {
		return <TopicNoteCard note={note} catalog={catalog} search={search} />;
	}
	if (note.type === "pitfall") {
		return <PitfallNoteCard note={note} catalog={catalog} search={search} />;
	}
	return <QuickNoteCard note={note} catalog={catalog} search={search} />;
}

/** 随记卡片：正文在时间线直出，过长时柔化截断并提供「继续阅读」详情入口。 */
function QuickNoteCard({
	note,
	catalog,
	search,
}: {
	note: PublicNote;
	catalog: Pick<PublicTag, "name" | "slug">[];
	search: NotesSearch;
}) {
	const long = isLongQuickNote(note);
	const clock = journalClock(note.published_at);
	const bookSearch = note.notebook ? { book: note.notebook.id } : {};

	return (
		<article>
			<Card className="min-w-0 gap-3 px-4.5 py-4.5 sm:px-5.5">
				{(note.notebook || note.project) && <NoteBadges note={note} showType={false} />}
				{note.title.trim() && (
					<h3 className="wrap-anywhere font-serif text-[1.0625rem] leading-snug font-medium">
						<Link
							to="/notes/$id"
							params={{ id: note.id }}
							search={bookSearch}
							className="rounded-sm underline-offset-4 hover:underline"
						>
							{note.title}
						</Link>
					</h3>
				)}
				<div className={cn("relative", long && "max-h-72 overflow-hidden")}>
					<div className="prose prose-sm prose-neutral max-w-none leading-relaxed prose-pre:rounded-lg prose-pre:border prose-pre:border-edge-hairline dark:prose-invert">
						<ArticleContent content={note.content_html} contentType="html" />
					</div>
					{long && (
						<div
							aria-hidden="true"
							className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-card via-card/85 to-transparent"
						/>
					)}
				</div>
				<footer className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-muted-foreground">
					<div className="flex flex-wrap items-center gap-3">
						<Link
							to="/notes/$id"
							params={{ id: note.id }}
							search={bookSearch}
							className="font-mono tabular-nums underline-offset-4 hover:text-foreground hover:underline"
						>
							{clock || "查看详情"}
						</Link>
						<NoteTags names={note.tags} catalog={catalog} search={search} />
					</div>
					{long && (
						<Link
							to="/notes/$id"
							params={{ id: note.id }}
							search={bookSearch}
							className="inline-flex items-center gap-1 font-medium text-foreground underline-offset-4 hover:underline"
						>
							继续阅读
							<ArrowRight {...iconProps(12)} />
						</Link>
					)}
				</footer>
			</Card>
		</article>
	);
}

/** 主题笔记卡片：带徽章、标题、摘要、小节数（N 节）与更新日期。 */
function TopicNoteCard({
	note,
	catalog,
	search,
}: {
	note: PublicNote;
	catalog: Pick<PublicTag, "name" | "slug">[];
	search: NotesSearch;
}) {
	const { title, excerpt } = notePreview(note, 180);
	const bookSearch = note.notebook ? { book: note.notebook.id } : {};
	const sections = note.section_count ?? 0;
	const updatedLabel = formatNoteShortDate(note.updated_at ?? note.published_at);

	return (
		<article>
			<Card className="min-w-0 gap-2.5 px-4.5 py-4.5 sm:px-5.5">
				<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
					<NoteBadges note={note} />
					<NoteTags names={note.tags} catalog={catalog} search={search} />
				</div>
				<h3 className="wrap-anywhere font-serif text-lg leading-snug font-medium">
					<Link
						to="/notes/$id"
						params={{ id: note.id }}
						search={bookSearch}
						className="rounded-sm underline-offset-4 hover:underline"
					>
						{title}
					</Link>
				</h3>
				{excerpt && excerpt !== title && (
					<p className="wrap-anywhere text-sm leading-relaxed text-muted-foreground">
						{excerpt}
					</p>
				)}
				<p className="font-mono text-xs text-muted-foreground tabular-nums">
					{sections > 0 ? `${sections} 节 · ` : ""}
					更新于 {updatedLabel}
				</p>
			</Card>
		</article>
	);
}

/** 踩坑卡片：沿用结构化现象/根因/修法/代码视图。 */
function PitfallNoteCard({
	note,
	catalog,
	search,
}: {
	note: PublicNote;
	catalog: Pick<PublicTag, "name" | "slug">[];
	search: NotesSearch;
}) {
	const { title, excerpt } = notePreview(note);
	const pitfall = note.pitfall;
	const hasPitfallContent =
		pitfall &&
		(pitfall.symptom.trim() ||
			pitfall.cause.trim() ||
			pitfall.remedy.trim() ||
			pitfall.code.trim());
	const bookSearch = note.notebook ? { book: note.notebook.id } : {};

	return (
		<article>
			<Card className="min-w-0 gap-2.5 px-4.5 py-4.5 font-serif sm:px-5.5">
				<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
					<NoteBadges note={note} />
					<NoteTags names={note.tags} catalog={catalog} search={search} />
				</div>
				<h3 className="wrap-anywhere text-[1.0625rem] leading-snug font-medium">
					<Link
						to="/notes/$id"
						params={{ id: note.id }}
						search={bookSearch}
						className="rounded-sm underline-offset-4 hover:underline"
					>
						{title}
					</Link>
				</h3>
				{hasPitfallContent ? (
					<NotePitfallContent pitfall={pitfall} />
				) : excerpt && excerpt !== title ? (
					<p className="wrap-anywhere text-sm leading-relaxed text-muted-foreground">
						{excerpt}
					</p>
				) : null}
			</Card>
		</article>
	);
}

export { isQuickLikeNoteType };
