import {
	evaluateResumePublishChecks,
	summarizeResumeChanges,
} from "@entities/resume/model/helpers";
import type { ResumeDocument, ResumeTemplateId } from "@entities/resume/model/types";
import {
	Button,
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Input,
} from "@violet/ui";
import { AlertCircle, AlertTriangle, Check } from "lucide-react";
import { useMemo, useState } from "react";

export interface PublishDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	draftDoc: ResumeDocument;
	publishedDoc: ResumeDocument | null;
	draftTemplateId: ResumeTemplateId;
	publishedTemplateId?: ResumeTemplateId;
	nextRevisionNo: number;
	isPending: boolean;
	onConfirmPublish: (note: string) => Promise<void>;
}

/**
 * 简历发布确认对话框：展示发布前完整性检查、相较上一版变更摘要与发布说明输入。
 */
export function PublishDialog({
	open,
	onOpenChange,
	draftDoc,
	publishedDoc,
	draftTemplateId,
	publishedTemplateId,
	nextRevisionNo,
	isPending,
	onConfirmPublish,
}: PublishDialogProps) {
	const [note, setNote] = useState("");

	const { checks, canPublish } = useMemo(() => evaluateResumePublishChecks(draftDoc), [draftDoc]);
	const diffLines = useMemo(
		() => summarizeResumeChanges(draftDoc, publishedDoc, draftTemplateId, publishedTemplateId),
		[draftDoc, publishedDoc, draftTemplateId, publishedTemplateId],
	);

	const handleSubmit = async () => {
		if (!canPublish || isPending) return;
		await onConfirmPublish(note.trim());
		setNote("");
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent size="md">
				<DialogHeader>
					<DialogTitle>发布第 {nextRevisionNo} 版</DialogTitle>
					<DialogDescription>
						发布后将更新公开主简历并生成一条不可变历史快照；后续改草稿不会影响已发布版本。
					</DialogDescription>
				</DialogHeader>

				<DialogBody className="space-y-4">
					{/* 完整性检查 */}
					<ul className="space-y-2 text-sm">
						{checks.map((c) => (
							<li key={c.title} className="flex items-start gap-2.5">
								{c.status === "ok" && (
									<Check className="mt-0.5 size-4 shrink-0 text-success" />
								)}
								{c.status === "warn" && (
									<AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
								)}
								{c.status === "error" && (
									<AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
								)}
								<div className="min-w-0">
									<p className="leading-snug">{c.title}</p>
									{c.detail && (
										<p className="text-xs text-muted-foreground">{c.detail}</p>
									)}
								</div>
							</li>
						))}
					</ul>

					{/* 变更摘要 */}
					<div className="rounded-xl bg-muted/70 px-3.5 py-3">
						<p className="mb-1.5 text-xs text-muted-foreground">
							{publishedDoc
								? `相较第 ${Math.max(1, nextRevisionNo - 1)} 版`
								: "本次发布"}
						</p>
						<div className="space-y-1 text-xs">
							{diffLines.map((line) => (
								<div
									key={`${line.kind}-${line.text}`}
									className="grid grid-cols-[16px_minmax(0,1fr)] gap-1.5"
								>
									<span
										className={`text-center font-mono ${
											line.kind === "add"
												? "text-success"
												: line.kind === "del"
													? "text-destructive"
													: "text-primary"
										}`}
									>
										{line.kind === "add"
											? "+"
											: line.kind === "del"
												? "-"
												: "~"}
									</span>
									<span>{line.text}</span>
								</div>
							))}
						</div>
					</div>

					{/* 发布说明 */}
					<div className="space-y-1.5">
						<label htmlFor="publish-note-input" className="text-xs font-medium">
							发布说明
							<span className="ml-1.5 font-normal text-muted-foreground">
								可选，只在历史版本里显示
							</span>
						</label>
						<Input
							id="publish-note-input"
							placeholder="例如：投递前精简项目经历"
							value={note}
							onChange={(e) => setNote(e.target.value)}
						/>
					</div>
				</DialogBody>

				<DialogFooter>
					<Button variant="secondary" onClick={() => onOpenChange(false)}>
						取消
					</Button>
					<Button disabled={!canPublish || isPending} onClick={handleSubmit}>
						{isPending ? "发布中…" : "发布"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
