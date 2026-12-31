import {
	noteCommitDay,
	useNoteDayCommits,
	usePublicNotebook,
	usePublishedNote,
} from "@entities/note/api/queries";
import type { PublicNote, PublicNotebookDetail } from "@entities/note/model/types";
import { CommitRow } from "@entities/note/ui/JournalProgressCard";
import { useTags } from "@features/tags/api/queries";
import { useArticleImagePreview } from "@shared/hooks/use-article-image-preview";
import { copyText } from "@shared/lib/clipboard";
import { formatDate } from "@shared/lib/date";
import { FloatingBack } from "@shared/ui/floating-back";
import ArticleContent from "@shared/ui/markdown-preview/ArticleContent";
import { Link } from "@tanstack/react-router";
import { Button, Card, Empty, iconProps, PageShell, Skeleton } from "@violet/ui";
import { cn } from "cn";
import { ArrowLeft, ArrowRight, BookMarked, Copy } from "lucide-react";
import { useMemo } from "react";
import { toast } from "sonner";
import {
	extractNoteHeadings,
	JOURNAL_TIME_ZONE,
	type NoteHeading,
	noteTitle,
} from "../model/display";
import { noteUrl } from "../model/navigation";
import { NoteBadges, NotePitfallContent, NoteTags } from "./NoteJournalMeta";

/**
 * 笔记详情页：
 * - 带 `?book=<id>` 进入时展示左侧笔记本章节目录与文末上下篇；
 * - 主题笔记（无 `?book`）且含 H2/H3 小节时展示左侧「本篇」目录；
 * - 随记与踩坑以干净单栏阅读呈现。
 */
export function NoteDetailPage({ noteId, bookId }: { noteId: string; bookId?: string }) {
	const { data: note, isLoading } = usePublishedNote(noteId);
	const { data: notebook } = usePublicNotebook(bookId);
	const { data: tags } = useTags();
	const articleImages = useArticleImagePreview();

	const headings = useMemo(
		() =>
			note && note.type === "topic" && !bookId ? extractNoteHeadings(note.content_html) : [],
		[note, bookId],
	);

	const showBookSidebar = Boolean(bookId && notebook && notebook.notes.length > 0);
	const showTopicToc = !showBookSidebar && headings.length > 0;
	const hasSidebar = showBookSidebar || showTopicToc;

	const currentBookIndex =
		showBookSidebar && notebook ? notebook.notes.findIndex((item) => item.id === noteId) : -1;
	const prevNote =
		showBookSidebar && notebook && currentBookIndex > 0
			? notebook.notes[currentBookIndex - 1]
			: null;
	const nextNote =
		showBookSidebar &&
		notebook &&
		currentBookIndex >= 0 &&
		currentBookIndex < notebook.notes.length - 1
			? notebook.notes[currentBookIndex + 1]
			: null;

	return (
		<PageShell>
			{showBookSidebar && notebook ? (
				<FloatingBack
					to={`/notes/book/${notebook.id}`}
					label={`返回《${notebook.title}》`}
				/>
			) : (
				<FloatingBack to="/notes" label="返回笔记" />
			)}

			{isLoading ? (
				<Card aria-busy="true" className="mx-auto max-w-3xl gap-5 p-6 sm:p-10">
					<Skeleton className="h-5 w-28" />
					<Skeleton className="h-9 w-4/5" />
					<Skeleton className="h-5 w-48" />
					<Skeleton className="h-24 w-full" />
				</Card>
			) : note ? (
				<div
					className={cn(
						"mx-auto",
						hasSidebar
							? "grid max-w-264 grid-cols-1 gap-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10"
							: "max-w-3xl",
					)}
				>
					{showBookSidebar && notebook && (
						<NotebookChapterSidebar notebook={notebook} activeNoteId={note.id} />
					)}
					{showTopicToc && <TopicHeadingSidebar headings={headings} />}

					<article className="min-w-0">
						<Card className="gap-6 p-5 sm:p-10">
							<header className="space-y-4 border-b border-edge-hairline pb-6">
								<div className="flex flex-wrap items-center justify-between gap-3">
									<NoteBadges note={note} />
									<Button
										size="sm"
										variant="ghost"
										leftIcon={<Copy {...iconProps(14)} />}
										onClick={async () => {
											const copied = await copyText(noteUrl(note.id, bookId));
											if (copied) {
												toast.success("笔记链接已复制");
											} else {
												toast.error("无法复制笔记链接");
											}
										}}
									>
										复制链接
									</Button>
								</div>
								<h1 className="wrap-anywhere font-serif text-2xl leading-snug tracking-tight sm:text-3xl">
									{noteTitle(note)}
								</h1>
								<div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
									<div className="flex flex-wrap items-center gap-3">
										<time dateTime={note.published_at}>
											{formatDate(
												note.published_at,
												"long-date",
												"—",
												JOURNAL_TIME_ZONE,
											)}
										</time>
										{note.type === "topic" &&
											note.updated_at &&
											note.updated_at.slice(0, 10) !==
												note.published_at.slice(0, 10) && (
												<span>
													更新于{" "}
													{formatDate(
														note.updated_at,
														"long-date",
														"—",
														JOURNAL_TIME_ZONE,
													)}
												</span>
											)}
									</div>
									<NoteTags names={note.tags} catalog={tags ?? []} />
								</div>
							</header>

							{note.pitfall && <NotePitfallContent pitfall={note.pitfall} />}

							<section
								{...articleImages.bind}
								className="prose prose-neutral max-w-none font-sans leading-relaxed prose-pre:rounded-lg prose-pre:border prose-pre:border-edge-hairline dark:prose-invert"
							>
								<ArticleContent content={note.content_html} contentType="html" />
							</section>

							<NoteLinkedCommits note={note} />

							{!showBookSidebar && note.notebook && (
								<div className="flex flex-wrap items-center justify-between gap-3 border-t border-edge-hairline pt-5 text-sm">
									<span className="inline-flex items-center gap-2 text-muted-foreground">
										<BookMarked {...iconProps(16)} />
										收录于笔记本《{note.notebook.title}》
									</span>
									<Link
										to="/notes/$id"
										params={{ id: note.id }}
										search={{ book: note.notebook.id }}
										className="font-medium text-foreground underline-offset-4 hover:underline"
									>
										打开笔记本目录阅读 →
									</Link>
								</div>
							)}

							{showBookSidebar && notebook && (prevNote || nextNote) && (
								<nav
									aria-label={`在《${notebook.title}》中继续`}
									className="grid grid-cols-1 gap-3 border-t border-edge-hairline pt-6 sm:grid-cols-2"
								>
									{prevNote ? (
										<Link
											to="/notes/$id"
											params={{ id: prevNote.id }}
											search={{ book: notebook.id }}
											className="group flex flex-col gap-1 rounded-lg border border-edge-hairline p-3.5 transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
										>
											<span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
												<ArrowLeft {...iconProps(12)} />
												上一篇
											</span>
											<span className="truncate font-serif text-sm font-medium group-hover:underline">
												{noteTitle(prevNote)}
											</span>
										</Link>
									) : (
										<div />
									)}
									{nextNote ? (
										<Link
											to="/notes/$id"
											params={{ id: nextNote.id }}
											search={{ book: notebook.id }}
											className="group flex flex-col items-end gap-1 rounded-lg border border-edge-hairline p-3.5 text-end transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
										>
											<span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
												下一篇
												<ArrowRight {...iconProps(12)} />
											</span>
											<span className="truncate font-serif text-sm font-medium group-hover:underline">
												{noteTitle(nextNote)}
											</span>
										</Link>
									) : null}
								</nav>
							)}
						</Card>
					</article>
				</div>
			) : (
				<Empty
					title="笔记不可用"
					description="这篇笔记可能已删除或不再公开。"
					className="py-20"
				/>
			)}
			{articleImages.preview}
		</PageShell>
	);
}

/** 笔记本阅读侧栏：按序号展示目录并高亮当前篇。 */
function NotebookChapterSidebar({
	notebook,
	activeNoteId,
}: {
	notebook: PublicNotebookDetail;
	activeNoteId: string;
}) {
	return (
		<aside aria-label="笔记本目录" className="space-y-3 lg:sticky lg:top-24 lg:self-start">
			<div className="px-2">
				<Link
					to="/notes/book/$id"
					params={{ id: notebook.id }}
					className="inline-flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground hover:text-foreground"
				>
					<BookMarked {...iconProps(14)} />
					<span className="truncate">{notebook.title}</span>
				</Link>
			</div>
			<ol className="space-y-0.5">
				{notebook.notes.map((item, idx) => {
					const active = item.id === activeNoteId;
					const number = String(idx + 1).padStart(2, "0");
					return (
						<li key={item.id}>
							<Link
								to="/notes/$id"
								params={{ id: item.id }}
								search={{ book: notebook.id }}
								aria-current={active ? "page" : undefined}
								className={cn(
									"flex items-baseline gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
									active
										? "bg-muted font-medium text-foreground"
										: "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
								)}
							>
								<span className="shrink-0 font-mono text-xs opacity-65 tabular-nums">
									{number}
								</span>
								<span className="min-w-0 truncate">{noteTitle(item)}</span>
							</Link>
						</li>
					);
				})}
			</ol>
		</aside>
	);
}

/** 主题笔记左侧粘性「本篇」小节目录。 */
function TopicHeadingSidebar({ headings }: { headings: NoteHeading[] }) {
	return (
		<aside aria-label="本篇目录" className="hidden lg:sticky lg:top-24 lg:block lg:self-start">
			<h2 className="mb-2.5 px-2 text-xs font-medium tracking-wide text-muted-foreground">
				本篇
			</h2>
			<nav>
				<ul className="space-y-1 border-s border-edge-hairline">
					{headings.map((heading) => (
						<li key={heading.id}>
							<a
								href={`#${heading.id}`}
								className={cn(
									"block truncate py-1 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
									heading.level === 2 ? "ps-3" : "ps-6 text-xs",
								)}
							>
								{heading.text}
							</a>
						</li>
					))}
				</ul>
			</nav>
		</aside>
	);
}

/** 笔记自动关联的提交：所属项目在发布当天的提交；没有项目或当天没提交时不显示。 */
function NoteLinkedCommits({ note }: { note: PublicNote }) {
	const day = noteCommitDay(note.published_at);
	const { data } = useNoteDayCommits(note.project?.id, day);
	if (!note.project || !data || data.commits.length === 0) return null;
	return (
		<section aria-label="当天的提交" className="space-y-2 border-t border-edge-hairline pt-5">
			<h2 className="text-sm font-medium">
				{note.project.title} 当天的 {data.commit_count} 次提交
			</h2>
			<ul>
				{data.commits.map((commit) => (
					<CommitRow commit={commit} key={commit.sha} />
				))}
			</ul>
		</section>
	);
}
