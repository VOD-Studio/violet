import type { PostDetail } from "@entities/post/model/types";
import { WaterToc } from "@entities/post/ui/water-toc";
import { ArticleRichContent } from "@features/article-rich-content";
import { useMe } from "@features/auth/api/queries";
import { useAnnotationSummary } from "@features/comments/api/queries";
import { ArticleAnnotations } from "@features/comments/ui/ArticleAnnotations";
import { useIncrementView } from "@features/posts/api/mutations";
import { usePost } from "@features/posts/api/queries";
import { ArticleSignature } from "@features/posts/ui/ArticleSignature";
import { PostDetailSkeleton } from "@features/posts/ui/PostDetailSkeleton";
import { useChapterContext, useSeriesDetail } from "@features/series/api";
import { useSettings } from "@features/settings/api/queries";
import { useArticleImagePreview } from "@shared/hooks/use-article-image-preview";
import { useScrollProgress } from "@shared/hooks/use-scroll-progress";
import { extractToc } from "@shared/hooks/use-toc";
import { extractMarkdownToc } from "@shared/lib/markdown/toc";
import { DeferredContent } from "@shared/ui/deferred-content/DeferredContent";
import { LAKE_PROSE } from "@shared/ui/lake-prose";
import { Link } from "@tanstack/react-router";
import { WaterButton } from "@violet/ui";
import { cn } from "cn";
import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./BlogDetailPage.module.css";
import { ReadingDock } from "./dock/ReadingDock";
import { NextReads } from "./next/NextReads";
import { ArticleTop } from "./top/ArticleTop";

/** 文章阅读页的路由输入，不持有路由定义或服务端加载器。 */
export interface BlogDetailPageProps {
	slug: string;
	/** 复用路由加载器取得的文章，使 SSR 正文与首次客户端渲染使用同一数据。 */
	initialPost?: PostDetail;
}

const loadCommentDrawer = () =>
	import("@features/comments/ui/CommentDrawer").then((module) => ({
		default: module.CommentDrawer,
	}));
const loadCommentSection = () =>
	import("@features/comments/ui/CommentSection").then((module) => ({
		default: module.CommentSection,
	}));

function ReadingProgress() {
	const progress = useScrollProgress();
	return (
		<div aria-hidden="true" className="fixed inset-x-0 top-0 z-50 h-0.75">
			<div
				className="h-full origin-left bg-progress"
				style={{ transform: `scaleX(${progress / 100})` }}
			/>
		</div>
	);
}

/** 组合文章正文、目录、原图预览与按需加载的评论交互。 */
export function BlogDetailPage({ slug, initialPost }: BlogDetailPageProps) {
	const { data: post, isLoading, error } = usePost(slug, initialPost);
	const { mutate: incrementView } = useIncrementView();
	const contentRef = useRef<HTMLElement>(null);
	const commentsRef = useRef<HTMLDivElement>(null);
	const articleImages = useArticleImagePreview();
	const { data: siteSettings } = useSettings();
	const siteCommentsEnabled = siteSettings?.comments_enabled ?? true;
	const commentsEnabled = siteCommentsEnabled && (post?.allow_comments ?? true);
	const annotationsEnabled = siteCommentsEnabled && (post?.allow_annotations ?? true);
	// 批注数据流：summary 轻量计数用于角标渲染，
	// 点击角标后按 block_id 懒加载完整批注。
	// 自由评论由 CommentSection 内部 useComments(type=free) 独立拉取，互不污染。
	const { data: summary } = useAnnotationSummary(annotationsEnabled ? (post?.id ?? "") : "");
	const me = useMe();
	const isLoggedIn = !!me.data;
	const { data: chapterCtx } = useChapterContext(slug);
	const { data: seriesDetail } = useSeriesDetail(chapterCtx?.series.slug ?? "");
	const [commentsOpen, setCommentsOpen] = useState(false);
	const [commentsRequested, setCommentsRequested] = useState(false);
	const openComments = () => {
		setCommentsRequested(true);
		setCommentsOpen(true);
	};
	const contentType = post?.content_html.trim() ? "html" : "markdown";
	const body = (contentType === "html" ? post?.content_html : post?.content_md) ?? "";
	const toc = useMemo(
		() => (contentType === "html" ? extractToc(body) : extractMarkdownToc(body)),
		[body, contentType],
	);

	// 章节方向键不接管输入域或模态对话框内的交互。
	useEffect(() => {
		if (!chapterCtx) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
			if (e.target instanceof Element && e.target.closest('[aria-modal="true"]')) return;
			const el = e.target as HTMLElement | null;
			if (
				el &&
				(el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)
			) {
				return;
			}
			const target =
				e.key === "ArrowLeft" ? chapterCtx.prev_chapter : chapterCtx.next_chapter;
			if (target) {
				window.location.assign(`/blog/${target.slug}`);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [chapterCtx]);
	useEffect(() => {
		if (!post?.id) return;
		// mutate 保留失败状态但不抛出，统计失败不影响阅读。
		incrementView(post.id);
	}, [post?.id, incrementView]);

	if (isLoading && !post) {
		return <PostDetailSkeleton />;
	}
	if (error || !post) {
		return (
			<div className="mx-auto flex min-h-[78vh] max-w-xl flex-col items-center px-6 pt-50 pb-20 text-center">
				<h1 className="font-bold text-[1.75rem]">文章加载失败</h1>
				<p className="mt-2.5 mb-6 text-muted-foreground">该文章可能不存在或已被删除。</p>
				<WaterButton asChild>
					<Link to="/blog">返回博客</Link>
				</WaterButton>
			</div>
		);
	}

	const hasToc = toc.length > 1;
	return (
		<div className={styles.page}>
			<ReadingProgress />
			{/* 浏览量乐观显示 +1 */}
			<ArticleTop
				key={post.slug}
				post={post}
				viewCount={post.view_count + 1}
				chapter={chapterCtx ?? null}
			/>
			<article className={styles.paper}>
				<div className={styles.columns} data-toc={hasToc || undefined}>
					{hasToc && (
						<aside className={styles.toc}>
							<WaterToc key={post.id} items={toc} contentRef={contentRef} />
						</aside>
					)}
					<div className={styles.reading}>
						<div className="relative">
							<main
								ref={contentRef}
								data-article-content
								onClick={articleImages.bind.onClick}
								onKeyDown={articleImages.bind.onKeyDown}
								className="min-w-0"
							>
								<ArticleRichContent
									key={post.id}
									content={body}
									contentType={contentType}
									className={LAKE_PROSE}
								/>
								{post.show_signature && post.author && (
									<ArticleSignature name={post.author.username} />
								)}
							</main>
							{annotationsEnabled && (
								<ArticleAnnotations
									key={post.id}
									contentRef={contentRef}
									summary={summary ?? []}
									postId={post.id}
									isLoggedIn={isLoggedIn}
								/>
							)}
						</div>
						{commentsEnabled && (
							<div ref={commentsRef} className={cn(styles.comments, "scroll-mt-16")}>
								<DeferredContent
									key={post.id}
									load={loadCommentSection}
									componentProps={{ postId: post.id }}
									label="评论"
									fallback={
										<div className="min-h-32 text-muted-foreground">
											评论将在接近时加载。
										</div>
									}
								/>
							</div>
						)}
						<ReadingDock
							key={post.id}
							postId={post.id}
							slug={slug}
							isLoggedIn={isLoggedIn}
							toc={toc}
							contentRef={contentRef}
							commentsRef={commentsRef}
							commentsEnabled={commentsEnabled}
							onOpenComments={openComments}
							series={
								chapterCtx
									? { title: chapterCtx.series.title, detail: seriesDetail }
									: undefined
							}
						/>
					</div>
				</div>
			</article>
			<NextReads slug={slug} chapter={chapterCtx} />

			{commentsEnabled && commentsRequested && (
				<div
					hidden={!commentsOpen}
					className="fixed right-4 top-20 z-50 w-120 max-w-[calc(100vw-2rem)]"
				>
					<DeferredContent
						key={post.id}
						defer={false}
						load={loadCommentDrawer}
						componentProps={{
							open: commentsOpen,
							onClose: () => setCommentsOpen(false),
							postId: post.id,
						}}
						label="评论面板"
						fallback={
							<div className="rounded-3xl bg-popover p-5 shadow-soft">
								<p role="status">正在加载评论…</p>
								<button
									type="button"
									onClick={() => setCommentsOpen(false)}
									className="mt-3 rounded-md px-2 py-1 text-primary focus-visible:outline-2 focus-visible:outline-ring"
								>
									关闭
								</button>
							</div>
						}
					/>
				</div>
			)}
			{articleImages.preview}
		</div>
	);
}
