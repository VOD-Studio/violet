import { useMyResumeRevisions, useRestoreMyResumeRevision } from "@entities/resume/api/queries";
import { resumeErrorMessage } from "@entities/resume/model/helpers";
import {
	Badge,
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
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";

export interface RevisionsDrawerProps {
	resumeId: string;
	currentVersion: number;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onRestored: () => void;
}

/**
 * 历史发布快照抽屉：浏览最近 20 次发布记录并支持一键恢复至工作稿。
 */
export function RevisionsDrawer({
	resumeId,
	currentVersion,
	open,
	onOpenChange,
	onRestored,
}: RevisionsDrawerProps) {
	const revisionsQuery = useMyResumeRevisions(resumeId, open);
	const restoreMutation = useRestoreMyResumeRevision(resumeId);

	const handleRestore = async (revId: string, revisionNo: number) => {
		try {
			await restoreMutation.mutateAsync({
				revId,
				expectedVersion: currentVersion,
			});
			toast.success(`已将版本 #${revisionNo} 恢复到工作稿（尚未覆盖线上发布版）`);
			onRestored();
			onOpenChange(false);
		} catch (err) {
			toast.error(resumeErrorMessage(err, "恢复历史版本失败"));
		}
	};

	const revisions = revisionsQuery.data ?? [];

	return (
		<Sheet open={open} onOpenChange={onOpenChange}>
			<SheetContent size="md">
				<SheetHeader>
					<SheetTitle>历史发布快照</SheetTitle>
					<SheetDescription>
						每次发布都会生成不可变快照；恢复仅覆盖当前工作稿，需再次发布才影响公开页。
					</SheetDescription>
				</SheetHeader>
				<SheetBody className="space-y-3 p-4">
					{revisionsQuery.isLoading ? (
						<div className="space-y-2">
							<Skeleton className="h-20 w-full" />
							<Skeleton className="h-20 w-full" />
						</div>
					) : revisions.length === 0 ? (
						<Empty
							title="暂无发布快照"
							description="完成首次发布后将在此记录历史版本。"
						/>
					) : (
						revisions.map((rev) => (
							<div
								key={rev.id}
								className="flex items-start justify-between gap-3 rounded-lg border p-3.5"
							>
								<div className="min-w-0 space-y-1">
									<div className="flex items-center gap-2">
										<Badge tone="neutral">#{rev.revision_no}</Badge>
										<span className="font-mono text-xs text-muted-foreground">
											{rev.template_id}
										</span>
									</div>
									<p className="text-sm font-medium">{rev.note || "常规发布"}</p>
									<p className="text-xs text-muted-foreground">
										{new Date(rev.created_at).toLocaleString("zh-CN")} ·{" "}
										{rev.doc_snapshot.basics.name || "未命名"}
									</p>
								</div>
								<Button
									size="sm"
									variant="secondary"
									disabled={restoreMutation.isPending}
									onClick={() => handleRestore(rev.id, rev.revision_no)}
								>
									<RotateCcw className="size-3.5" />
									恢复到工作稿
								</Button>
							</div>
						))
					)}
				</SheetBody>
			</SheetContent>
		</Sheet>
	);
}
