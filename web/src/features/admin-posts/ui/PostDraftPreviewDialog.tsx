import { imageUrl } from "@shared/lib/image-url";
import ArticleContent from "@shared/ui/markdown-preview/ArticleContent";
import {
	Badge,
	Dialog,
	DialogBody,
	DialogContent,
	DialogHeader,
	DialogTitle,
	Empty,
	Tag,
} from "@violet/ui";

export interface PostDraftPreviewDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	slug: string;
	contentHtml: string;
	contentMd: string;
	coverImage?: string;
	tags: string[];
	seriesLabel?: string;
	canonicalUrl?: string;
	wordCount: number;
	readingMinutes: number;
}

/** 预览当前编辑器内未提交的实时内容，无需先保存到服务端。 */
export function PostDraftPreviewDialog({
	open,
	onOpenChange,
	title,
	slug,
	contentHtml,
	contentMd,
	coverImage,
	tags,
	seriesLabel,
	canonicalUrl,
	wordCount,
	readingMinutes,
}: PostDraftPreviewDialogProps) {
	const hasHtml = contentHtml.trim().length > 0;
	const body = hasHtml ? contentHtml : contentMd;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent size="xl" className="h-[85dvh]" aria-describedby={undefined}>
				<DialogHeader>
					<DialogTitle>实时预览{title.trim() ? ` · ${title.trim()}` : ""}</DialogTitle>
				</DialogHeader>
				<DialogBody>
					<article className="mx-auto max-w-175 space-y-6 pb-8">
						<header className="space-y-3 border-b border-edge-hairline pb-4">
							{seriesLabel ? (
								<p className="text-sm font-medium text-primary">{seriesLabel}</p>
							) : null}
							<h1 className="text-2xl font-semibold tracking-tight md:text-3xl">
								{title.trim() || "未命名文章"}
							</h1>
							<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
								<span className="tabular-nums">{wordCount} 字</span>
								<span>·</span>
								<span className="tabular-nums">约 {readingMinutes} 分钟</span>
								{slug.trim() ? (
									<>
										<span>·</span>
										<span className="font-mono">/blog/{slug.trim()}</span>
									</>
								) : null}
								{canonicalUrl ? (
									<Badge tone="neutral" className="px-1.5 py-0 text-[11px]">
										转载
									</Badge>
								) : null}
							</div>
							{canonicalUrl ? (
								<p className="text-xs text-muted-foreground">
									原文地址：
									<a
										href={canonicalUrl}
										target="_blank"
										rel="noopener noreferrer"
										className="underline hover:text-foreground"
									>
										{canonicalUrl}
									</a>
								</p>
							) : null}
							{tags.length > 0 ? (
								<div className="flex flex-wrap gap-1.5">
									{tags.map((tag) => (
										<Tag key={tag} size="xs">
											{tag}
										</Tag>
									))}
								</div>
							) : null}
						</header>
						{coverImage ? (
							<img
								src={imageUrl(coverImage, { w: 1200, format: "webp" })}
								alt=""
								className="max-h-80 w-full rounded-xl object-cover"
							/>
						) : null}
						{body.trim() ? (
							<div className="prose max-w-none dark:prose-invert">
								<ArticleContent
									content={body}
									contentType={hasHtml ? "html" : "markdown"}
								/>
							</div>
						) : (
							<Empty
								variant="plain"
								title="暂无正文内容"
								description="在编辑器中写入正文后会在这里实时预览。"
							/>
						)}
					</article>
				</DialogBody>
			</DialogContent>
		</Dialog>
	);
}
