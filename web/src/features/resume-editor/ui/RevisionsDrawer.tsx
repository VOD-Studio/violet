import { useMyResumeRevisions, useRestoreMyResumeRevision } from "@entities/resume/api/queries";
import { getResumeTemplateName, resumeErrorMessage } from "@entities/resume/model/helpers";
import type { ResumeRevisionDTO } from "@entities/resume/model/types";
import { ResumePaper } from "@entities/resume/ui/ResumeDocumentView";
import {
	Button,
	Empty,
	Sheet,
	SheetBody,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
	Skeleton,
} from "@violet/ui";
import { Pencil, RotateCcw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

export interface RevisionsDrawerProps {
	resumeId: string;
	currentVersion: number;
	hasUnpublishedChanges: boolean;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** 当前正在只读预览的历史快照，null 表示查看工作稿 */
	previewRevision: ResumeRevisionDTO | null;
	onSelectPreviewRevision: (rev: ResumeRevisionDTO | null) => void;
	onRestored: () => void;
}

/**
 * 历史发布快照抽屉：每版配首页纸面缩略图，点选在右侧预览区只读查看，确认后恢复至工作稿。
 */
export function RevisionsDrawer({
	resumeId,
	currentVersion,
	hasUnpublishedChanges,
	open,
	onOpenChange,
	previewRevision,
	onSelectPreviewRevision,
	onRestored,
}: RevisionsDrawerProps) {
	const revisionsQuery = useMyResumeRevisions(resumeId, open);
	const restoreMutation = useRestoreMyResumeRevision(resumeId);
	const [confirmingId, setConfirmingId] = useState<string | null>(null);

	const handleRestore = async (rev: ResumeRevisionDTO) => {
		try {
			await restoreMutation.mutateAsync({
				revId: rev.id,
				expectedVersion: currentVersion,
			});
			toast.success(`已用第 ${rev.revision_no} 版覆盖工作稿（已发布版本不变）`);
			setConfirmingId(null);
			onSelectPreviewRevision(null);
			onRestored();
			onOpenChange(false);
		} catch (err) {
			toast.error(resumeErrorMessage(err, "恢复历史版本失败"));
		}
	};

	const revisions = revisionsQuery.data ?? [];
	const latestNo = revisions[0]?.revision_no;

	return (
		<Sheet
			open={open}
			onOpenChange={(next) => {
				if (!next) {
					setConfirmingId(null);
					onSelectPreviewRevision(null);
				}
				onOpenChange(next);
			}}
		>
			<SheetContent size="md">
				<SheetHeader>
					<SheetTitle>历史版本</SheetTitle>
					<SheetDescription>
						{revisions.length} 次发布 · 恢复只改写工作稿，已发布版本不变
					</SheetDescription>
				</SheetHeader>
				<SheetBody className="space-y-2 p-4">
					{/* 当前工作稿入口 */}
					<button
						type="button"
						onClick={() => {
							setConfirmingId(null);
							onSelectPreviewRevision(null);
						}}
						className={`grid w-full grid-cols-[79px_minmax(0,1fr)] items-center gap-4 rounded-xl p-2.5 text-left transition-all ${
							previewRevision === null
								? "bg-card shadow-sm ring-1 ring-border"
								: "hover:bg-muted/60"
						}`}
					>
						<span className="flex h-14 w-[79px] items-center justify-center rounded-sm bg-primary/10 text-primary">
							<Pencil className="size-4" />
						</span>
						<span className="min-w-0">
							<span className="block font-semibold text-sm">工作稿</span>
							<span className="block text-xs text-muted-foreground">
								{hasUnpublishedChanges ? "包含未发布修改" : "与当前发布版一致"}
							</span>
						</span>
					</button>

					<p className="px-2 pt-3 pb-1 text-xs text-muted-foreground">已发布</p>

					{revisionsQuery.isLoading ? (
						<div className="space-y-2.5">
							<Skeleton className="h-32 w-full" />
							<Skeleton className="h-32 w-full" />
						</div>
					) : revisions.length === 0 ? (
						<Empty
							title="暂无发布快照"
							description="完成首次发布后将在此记录不可变历史版本。"
						/>
					) : (
						revisions.map((rev) => {
							const isSelected = previewRevision?.id === rev.id;
							const isLatest = rev.revision_no === latestNo;
							const isAsking = confirmingId === rev.id;
							return (
								<div
									key={rev.id}
									className={`rounded-xl transition-all ${
										isSelected
											? "bg-card shadow-sm ring-1 ring-border"
											: "hover:bg-muted/60"
									}`}
								>
									<button
										type="button"
										onClick={() => {
											setConfirmingId(null);
											onSelectPreviewRevision(isSelected ? null : rev);
										}}
										aria-expanded={isSelected}
										className="grid w-full grid-cols-[79px_minmax(0,1fr)] items-center gap-4 p-2.5 text-left"
									>
										<span className="rp-sheet-surface pointer-events-none block h-28 w-[79px] overflow-hidden rounded-[2px]">
											<ResumePaper
												document={rev.doc_snapshot}
												templateId={rev.template_id}
												themeConfig={rev.theme_config}
												locale={rev.locale}
												zoom={0.1}
												flat
												firstPageOnly
											/>
										</span>
										<span className="flex min-w-0 flex-col gap-1">
											<span className="flex items-center gap-2">
												<strong className="font-semibold text-sm">
													第 {rev.revision_no} 版
												</strong>
												{isLatest && (
													<span className="inline-flex items-center gap-1 text-xs text-success">
														<span className="size-1.5 rounded-full bg-current" />
														当前发布
													</span>
												)}
											</span>
											<span className="line-clamp-2 text-xs text-foreground">
												{rev.note || "常规发布"}
											</span>
											<span className="text-xs text-muted-foreground">
												<span className="font-mono">
													{new Date(rev.created_at).toLocaleString(
														"zh-CN",
													)}
												</span>{" "}
												· {getResumeTemplateName(rev.template_id)}
											</span>
										</span>
									</button>

									{isSelected && (
										<div className="flex flex-wrap items-center gap-2 px-2.5 pb-3 pl-[105px]">
											{isAsking ? (
												<>
													<span className="w-full text-xs text-muted-foreground">
														恢复后会替换当前工作稿，不影响已发布版本
													</span>
													<Button
														size="sm"
														variant="secondary"
														onClick={() => setConfirmingId(null)}
													>
														取消
													</Button>
													<Button
														size="sm"
														disabled={restoreMutation.isPending}
														onClick={() => handleRestore(rev)}
													>
														{restoreMutation.isPending
															? "恢复中…"
															: "确认恢复"}
													</Button>
												</>
											) : (
												<Button
													size="sm"
													variant="secondary"
													onClick={() => setConfirmingId(rev.id)}
												>
													<RotateCcw className="size-3.5" />
													恢复到工作稿
												</Button>
											)}
										</div>
									)}
								</div>
							);
						})
					)}
				</SheetBody>
			</SheetContent>
		</Sheet>
	);
}
