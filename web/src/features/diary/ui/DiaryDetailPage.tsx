import { useDeleteDiary, useDiaryDetail } from "@entities/diary/api/queries";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { useArticleImagePreview } from "@shared/hooks/use-article-image-preview";
import { copyText } from "@shared/lib/clipboard";
import { FloatingBack } from "@shared/ui/floating-back";
import ArticleContent from "@shared/ui/markdown-preview/ArticleContent";
import { useNavigate } from "@tanstack/react-router";
import {
	Avatar,
	Button,
	Card,
	ConfirmDialog,
	Empty,
	iconProps,
	PageShell,
	Skeleton,
	Tag,
} from "@violet/ui";
import { Copy, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
	diaryDisplayTitle,
	diaryUrl,
	formatDiaryDateParts,
	formatDiaryDateTime,
} from "../model/display";
import { DiaryImageGrid } from "./DiaryPage";

/** 单篇莫芙日记详情页：展示完整正文、配图、复制链接与管理员删除入口。 */
export function DiaryDetailPage({ diaryId }: { diaryId: string }) {
	const { data: diary, isLoading, isError, refetch } = useDiaryDetail(diaryId);
	const canManage = useHasPermission("note:manage");
	const deleteDiary = useDeleteDiary();
	const navigate = useNavigate();
	const articleImages = useArticleImagePreview();
	const [confirmOpen, setConfirmOpen] = useState(false);

	const handleDelete = () => {
		if (!diary) return;
		deleteDiary.mutate(diary.id, {
			onSuccess: () => {
				setConfirmOpen(false);
				toast.success("日记已删除");
				void navigate({ to: "/diary", search: {} });
			},
			onError: (err) => {
				toast.error(err instanceof Error ? err.message : "删除日记失败");
			},
		});
	};

	const authorName = diary
		? diary.author.display_name || diary.author.username || "Mofu"
		: "Mofu";
	const dateParts = diary ? formatDiaryDateParts(diary.diary_date) : null;

	return (
		<PageShell>
			<FloatingBack to="/diary" label="返回莫芙日记" />

			{isLoading ? (
				<Card aria-busy="true" className="mx-auto max-w-3xl gap-5 p-6 sm:p-10">
					<Skeleton className="h-5 w-32" />
					<Skeleton className="h-9 w-2/3" />
					<Skeleton className="h-28 w-full" />
				</Card>
			) : isError ? (
				<Empty
					title="日记加载失败"
					description="暂时无法读取这篇日记，请重试。"
					action={<Button onClick={() => void refetch()}>重试</Button>}
					className="py-20"
				/>
			) : diary ? (
				<article className="mx-auto max-w-3xl">
					<Card className="gap-6 p-5 sm:p-10">
						<header className="space-y-4 border-b border-edge-hairline pb-6">
							<div className="flex flex-wrap items-center justify-between gap-3">
								<div className="flex items-center gap-2.5">
									<Avatar
										src={diary.author.avatar_url || undefined}
										name={authorName}
										alt=""
										size={32}
										shape="square"
									/>
									<span className="text-sm font-medium">{authorName}</span>
									{diary.author.is_bot && (
										<Tag size="xs" tone="accent">
											Bot
										</Tag>
									)}
									{diary.mood && <Tag size="sm">{diary.mood}</Tag>}
								</div>
								<div className="flex items-center gap-1.5">
									<Button
										size="sm"
										variant="ghost"
										leftIcon={<Copy {...iconProps(14)} />}
										onClick={async () => {
											const copied = await copyText(diaryUrl(diary.id));
											if (copied) {
												toast.success("日记链接已复制");
											} else {
												toast.error("无法复制日记链接");
											}
										}}
									>
										复制链接
									</Button>
									{canManage && (
										<Button
											size="sm"
											variant="ghost"
											leftIcon={<Trash2 {...iconProps(14)} />}
											onClick={() => setConfirmOpen(true)}
										>
											删除
										</Button>
									)}
								</div>
							</div>

							<h1 className="wrap-anywhere font-serif text-2xl leading-snug tracking-tight sm:text-3xl">
								{diaryDisplayTitle(diary)}
							</h1>

							<div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
								<time dateTime={diary.diary_date}>
									{diary.diary_date}
									{dateParts?.weekday ? ` · ${dateParts.weekday}` : ""}
								</time>
								<span>写于 {formatDiaryDateTime(diary.created_at)}</span>
							</div>
						</header>

						<section {...articleImages.bind} className="space-y-6">
							<div className="prose prose-neutral max-w-none font-sans leading-relaxed prose-pre:rounded-lg prose-pre:border prose-pre:border-edge-hairline dark:prose-invert">
								<ArticleContent content={diary.content_html} contentType="html" />
							</div>

							{diary.images.length > 0 && <DiaryImageGrid images={diary.images} />}
						</section>
					</Card>
				</article>
			) : (
				<Empty
					title="日记不存在"
					description="这篇莫芙日记可能已被删除。"
					className="py-20"
				/>
			)}

			{diary && (
				<ConfirmDialog
					open={confirmOpen}
					onOpenChange={setConfirmOpen}
					title={`永久删除「${diaryDisplayTitle(diary)}」？`}
					description="删除后无法恢复，并会释放该日记关联的本地素材引用。"
					confirmLabel="永久删除"
					loading={deleteDiary.isPending}
					error={
						deleteDiary.isError
							? deleteDiary.error instanceof Error
								? deleteDiary.error.message
								: "删除失败，请重试"
							: undefined
					}
					onConfirm={handleDelete}
				/>
			)}
			{articleImages.preview}
		</PageShell>
	);
}
