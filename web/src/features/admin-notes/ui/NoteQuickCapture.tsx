import { noteCommitDay, useNoteDayCommits } from "@entities/note/api/queries";
import {
	NOTE_TYPE_LABELS,
	type NoteType,
	PRIMARY_NOTE_TYPES,
	type PrimaryNoteType,
} from "@entities/note/model/types";
import { useProjects } from "@entities/project/api/queries";
import { useQuickNote } from "@features/admin-notes/api/mutations";
import { useAdminNotebooks } from "@features/admin-notes/api/queries";
import { NOTE_FORM_DEFAULTS } from "@features/admin-notes/model/schema";
import type { NoteSaveRequest } from "@features/admin-notes/model/types";
import {
	Button,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Textarea,
	ToggleGroup,
	ToggleGroupItem,
} from "@violet/ui";
import { useState } from "react";
import { toast } from "sonner";
import { linkedCommitsHint } from "./NoteJournalFields";

const NONE_OPTION = "none";

/** 按形态切换快记提示。 */
const PLACEHOLDERS: Record<NoteType, string> = {
	quick: "记一句想法、摘录或随手灵感",
	topic: "梳理一个主题：可用 ## / ### 拆小节",
	pitfall: "现象、原因、怎么修",
	unclassified: "记一句想法、摘录或随手灵感",
	idea: "想到什么",
	excerpt: "摘一句，写上出处",
};

/**
 * 清单上方的快记卡：选形态、写正文、可归入笔记本或关联公开项目，存草稿或直接发布。
 * 标题、标签与踩坑的现象、根因、修法留给完整编辑补。
 */
export function NoteQuickCapture({
	todayCount,
	onOpenFull,
}: {
	/** 今天已经记了几条；未读到时不显示。 */
	todayCount?: number;
	/** 打开完整编辑（新建）。 */
	onOpenFull?: () => void;
}) {
	const [type, setType] = useState<PrimaryNoteType>("quick");
	const [body, setBody] = useState("");
	const [notebookId, setNotebookId] = useState<string | null>(null);
	const [projectId, setProjectId] = useState<string | null>(null);
	const notebooks = useAdminNotebooks();
	const projects = useProjects();
	const linked = useNoteDayCommits(projectId, noteCommitDay());
	const quick = useQuickNote();
	const empty = body.trim().length === 0;

	const submit = (publish: boolean) => {
		if (empty || quick.isPending) return;
		const request: NoteSaveRequest = {
			title: "",
			content_md: body,
			tags: [],
			journal: {
				type,
				project_id: projectId,
				notebook_id: notebookId,
				notebook_order: 0,
				pitfall: type === "pitfall" ? NOTE_FORM_DEFAULTS.journal.pitfall : null,
			},
		};
		quick.mutate(
			{ request, publish },
			{
				onSuccess: ({ publishError }) => {
					setBody("");
					if (publishError) toast.error(`已存为草稿，但发布失败：${publishError}`);
					else toast.success(publish ? "已记下并发布" : "已存为草稿，只有后台能看到");
				},
				onError: (err) => toast.error(err.message || "保存失败，内容还在输入框里"),
			},
		);
	};

	const hint =
		type === "pitfall"
			? "现象、根因、修法和是否解决，可以稍后在完整编辑里补。"
			: type === "topic"
				? "主题笔记建议补充标题，并用二级/三级标题拆小节，详情页自动生成目录。"
				: (linkedCommitsHint(projectId, linked.data, false) ??
					"随记会在笔记流里直接展开正文，超出一段时自动折叠。");

	return (
		<section
			aria-label="快记"
			className="mb-4 rounded-xl border border-edge-hairline bg-card p-3 sm:p-4"
		>
			<div className="flex flex-wrap items-center gap-3">
				<ToggleGroup
					type="single"
					aria-label="快记类型"
					value={type}
					onValueChange={(next) => {
						const picked = PRIMARY_NOTE_TYPES.find((candidate) => candidate === next);
						if (picked) setType(picked);
					}}
				>
					{PRIMARY_NOTE_TYPES.map((value) => (
						<ToggleGroupItem key={value} value={value}>
							{NOTE_TYPE_LABELS[value]}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
				{todayCount !== undefined ? (
					<span className="ml-auto text-xs text-muted-foreground tabular-nums">
						今天已经记了 {todayCount} 条
					</span>
				) : null}
			</div>
			<Textarea
				aria-label="快记正文"
				className="mt-3"
				rows={3}
				placeholder={PLACEHOLDERS[type]}
				value={body}
				onChange={(event) => setBody(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
						event.preventDefault();
						submit(true);
					}
				}}
			/>
			<div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
				<Select
					value={notebookId ?? NONE_OPTION}
					onValueChange={(next) => setNotebookId(next === NONE_OPTION ? null : next)}
				>
					<SelectTrigger className="h-8 w-44" aria-label="归入笔记本">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value={NONE_OPTION}>不归入笔记本</SelectItem>
						{notebooks.data?.map((book) => (
							<SelectItem key={book.id} value={book.id}>
								{book.title}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				<Select
					value={projectId ?? NONE_OPTION}
					onValueChange={(next) => setProjectId(next === NONE_OPTION ? null : next)}
				>
					<SelectTrigger className="h-8 w-44" aria-label="关联项目">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value={NONE_OPTION}>不关联项目</SelectItem>
						{projects.data?.map((project) => (
							<SelectItem key={project.id} value={project.id}>
								{project.title}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				<p className="min-w-0 flex-1 basis-48 text-xs text-muted-foreground">{hint}</p>
				<div className="ml-auto flex gap-2">
					{onOpenFull ? (
						<Button size="sm" variant="ghost" onClick={onOpenFull}>
							完整编辑
						</Button>
					) : null}
					<Button
						size="sm"
						variant="outline"
						disabled={empty || quick.isPending}
						onClick={() => submit(false)}
					>
						存草稿
					</Button>
					<Button
						size="sm"
						variant="primary"
						disabled={empty || quick.isPending}
						onClick={() => submit(true)}
						title="记下并发布到公开笔记（Ctrl/⌘ + Enter）"
					>
						记下
					</Button>
				</div>
			</div>
		</section>
	);
}
