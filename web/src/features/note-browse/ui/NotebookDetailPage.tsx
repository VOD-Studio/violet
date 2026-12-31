import { usePublicNotebook } from "@entities/note/api/queries";
import { isQuickLikeNoteType, NOTE_TYPE_LABELS } from "@entities/note/model/types";
import { formatDate } from "@shared/lib/date";
import { Link } from "@tanstack/react-router";
import { Badge, Button, Card, Empty, iconProps, PageShell, Skeleton } from "@violet/ui";
import { ArrowLeft, ArrowRight, BookMarked } from "lucide-react";
import { JOURNAL_TIME_ZONE, notePreview } from "../model/display";

/** 公开笔记本概览页：展示笔记本简介、笔记数、「从第一篇读起」与有序编号清单。 */
export function NotebookDetailPage({ bookId }: { bookId: string }) {
	const { data: book, isLoading, isError, refetch } = usePublicNotebook(bookId);
	const firstNote = book?.notes[0];

	return (
		<PageShell className="lg:pt-16.5">
			<div className="mx-auto max-w-220">
				<div className="mb-6">
					<Link
						to="/notes"
						search={{}}
						className="inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
					>
						<ArrowLeft {...iconProps(14)} />
						全部笔记
					</Link>
				</div>

				{isLoading ? (
					<div aria-busy="true" className="space-y-4">
						<Skeleton className="h-10 w-64" />
						<Skeleton className="h-5 w-96" />
						<Skeleton className="h-24 rounded-xl" />
						<Skeleton className="h-24 rounded-xl" />
					</div>
				) : isError ? (
					<Empty
						title="笔记本加载失败"
						description="暂时无法读取该笔记本，请重试。"
						action={<Button onClick={() => void refetch()}>重试</Button>}
						className="py-20"
					/>
				) : book ? (
					<>
						<header className="space-y-4 border-b border-edge-hairline pb-7">
							<div className="inline-flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground">
								<BookMarked {...iconProps(14)} />
								笔记本
							</div>
							<h1 className="wrap-anywhere font-serif text-3xl leading-tight tracking-tight sm:text-4xl">
								{book.title}
							</h1>
							{book.description.trim() && (
								<p className="max-w-160 text-sm leading-relaxed text-muted-foreground">
									{book.description}
								</p>
							)}
							<div className="flex flex-wrap items-center gap-4 pt-1">
								<span className="font-mono text-xs text-muted-foreground tabular-nums">
									共 {book.note_count} 篇笔记
								</span>
								{firstNote && (
									<Button
										asChild
										size="sm"
										variant="primary"
										rightIcon={<ArrowRight {...iconProps(14)} />}
									>
										<Link
											to="/notes/$id"
											params={{ id: firstNote.id }}
											search={{ book: book.id }}
										>
											从第一篇读起
										</Link>
									</Button>
								)}
							</div>
						</header>

						{book.notes.length === 0 ? (
							<Empty
								title="笔记本里还没有已发布的笔记"
								description="等作者往这本笔记本里放入已发布笔记后，会按阅读顺序排在这里。"
								className="py-20"
							/>
						) : (
							<ol className="mt-8 space-y-3">
								{book.notes.map((note, index) => {
									const number = String(index + 1).padStart(2, "0");
									const { title, excerpt } = notePreview(note, 140);
									const badgeLabel = isQuickLikeNoteType(note.type)
										? "随记"
										: NOTE_TYPE_LABELS[note.type];
									const badgeTone =
										note.type === "pitfall"
											? "danger"
											: note.type === "topic"
												? "accent"
												: "neutral";
									return (
										<li key={note.id}>
											<Link
												to="/notes/$id"
												params={{ id: note.id }}
												search={{ book: book.id }}
												className="group block rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
											>
												<Card className="flex-row items-start gap-4 px-5 py-4 transition-colors group-hover:bg-muted/40">
													<span className="pt-0.5 font-mono text-sm font-medium text-muted-foreground tabular-nums">
														{number}
													</span>
													<div className="min-w-0 flex-1 space-y-1.5">
														<div className="flex flex-wrap items-center gap-2">
															<h2 className="wrap-anywhere font-serif text-base font-medium group-hover:underline">
																{title}
															</h2>
															<Badge tone={badgeTone}>
																{badgeLabel}
															</Badge>
														</div>
														{excerpt && excerpt !== title && (
															<p className="line-clamp-2 text-sm text-muted-foreground">
																{excerpt}
															</p>
														)}
														<p className="font-mono text-xs text-muted-foreground tabular-nums">
															{note.section_count &&
															note.section_count > 0
																? `${note.section_count} 节 · `
																: ""}
															{formatDate(
																note.published_at,
																"dotted-date",
																"—",
																JOURNAL_TIME_ZONE,
															)}
														</p>
													</div>
												</Card>
											</Link>
										</li>
									);
								})}
							</ol>
						)}
					</>
				) : (
					<Empty
						title="笔记本不存在"
						description="这本笔记本可能已被删除。"
						className="py-20"
					/>
				)}
			</div>
		</PageShell>
	);
}
