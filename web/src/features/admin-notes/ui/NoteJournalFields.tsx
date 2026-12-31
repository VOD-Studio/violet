import { noteCommitDay, useNoteDayCommits } from "@entities/note/api/queries";
import {
	NOTE_TYPE_LABELS,
	NOTE_TYPES,
	type NoteType,
	PRIMARY_NOTE_TYPES,
} from "@entities/note/model/types";
import { useProjects } from "@entities/project/api/queries";
import { useAdminNotebooks } from "@features/admin-notes/api/queries";
import { NOTE_FORM_DEFAULTS, type NoteJournalForm } from "@features/admin-notes/model/schema";
import {
	Checkbox,
	Field,
	Label,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Textarea,
} from "@violet/ui";
import { useId } from "react";

const NONE_OPTION = "none";
const PITFALL_TEXT_FIELDS = [
	{ name: "symptom", label: "现象" },
	{ name: "cause", label: "根因" },
	{ name: "remedy", label: "修法" },
	{ name: "code", label: "代码" },
] as const;

/** 笔记属性由宿主表单持有；切离踩坑类型时清除踩坑输入。 */
export interface NoteJournalFieldsProps {
	value: NoteJournalForm;
	onChange: (value: NoteJournalForm) => void;
	/** 已发布笔记的发布时刻；草稿与新笔记为空，按今天关联提交。 */
	publishedAt?: string | null;
}

/** 快速笔记与全屏工作台共用的笔记形态、笔记本、项目与踩坑字段。 */
export function NoteJournalFields({ value, onChange, publishedAt }: NoteJournalFieldsProps) {
	const projects = useProjects();
	const notebooks = useAdminNotebooks();
	const commitDay = noteCommitDay(publishedAt ?? new Date());
	const linked = useNoteDayCommits(value.project_id, commitDay);
	const resolvedId = useId();
	const unavailableProject =
		value.project_id !== null &&
		!projects.data?.some((project) => project.id === value.project_id)
			? value.project_id
			: null;
	const unavailableNotebook =
		value.notebook_id !== null && !notebooks.data?.some((book) => book.id === value.notebook_id)
			? value.notebook_id
			: null;

	const visibleTypes: NoteType[] = (PRIMARY_NOTE_TYPES as readonly NoteType[]).includes(
		value.type,
	)
		? [...PRIMARY_NOTE_TYPES]
		: [...PRIMARY_NOTE_TYPES, value.type];

	return (
		<div>
			<Field label="形态" orientation="horizontal">
				<Select
					value={value.type}
					onValueChange={(next) => {
						const type = NOTE_TYPES.find((candidate) => candidate === next);
						if (!type || type === value.type) return;
						onChange({ ...value, type, pitfall: NOTE_FORM_DEFAULTS.journal.pitfall });
					}}
				>
					<SelectTrigger className="w-full">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{visibleTypes.map((type) => (
							<SelectItem key={type} value={type}>
								{NOTE_TYPE_LABELS[type]}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</Field>
			<Field
				label="笔记本"
				optional
				orientation="horizontal"
				checking={notebooks.isLoading ? "正在加载笔记本…" : undefined}
				hint={notebooks.isError ? "笔记本列表加载失败" : undefined}
			>
				<Select
					value={value.notebook_id ?? NONE_OPTION}
					onValueChange={(notebookId) =>
						onChange({
							...value,
							notebook_id: notebookId === NONE_OPTION ? null : notebookId,
						})
					}
				>
					<SelectTrigger className="w-full">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value={NONE_OPTION}>不归入笔记本</SelectItem>
						{unavailableNotebook ? (
							<SelectItem value={unavailableNotebook} disabled>
								已选笔记本
							</SelectItem>
						) : null}
						{notebooks.data?.map((book) => (
							<SelectItem key={book.id} value={book.id}>
								{book.title}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</Field>
			<Field
				label="关联项目"
				optional
				orientation="horizontal"
				checking={projects.isLoading ? "正在加载公开项目…" : undefined}
				hint={
					projects.isError
						? "公开项目列表加载失败"
						: linkedCommitsHint(value.project_id, linked.data, Boolean(publishedAt))
				}
			>
				<Select
					value={value.project_id ?? NONE_OPTION}
					onValueChange={(projectId) =>
						onChange({
							...value,
							project_id: projectId === NONE_OPTION ? null : projectId,
						})
					}
				>
					<SelectTrigger className="w-full">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value={NONE_OPTION}>不关联项目</SelectItem>
						{unavailableProject ? (
							<SelectItem value={unavailableProject} disabled>
								已关联项目
							</SelectItem>
						) : null}
						{projects.data?.map((project) => (
							<SelectItem key={project.id} value={project.id}>
								{project.title}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</Field>
			{value.type === "pitfall" ? (
				<>
					{PITFALL_TEXT_FIELDS.map(({ name, label }) => (
						<Field key={name} label={label} optional orientation="horizontal">
							<Textarea
								rows={2}
								className={name === "code" ? "font-mono" : undefined}
								value={value.pitfall[name]}
								onChange={(event) =>
									onChange({
										...value,
										pitfall: { ...value.pitfall, [name]: event.target.value },
									})
								}
							/>
						</Field>
					))}
					<div className="flex items-center gap-2">
						<Checkbox
							id={resolvedId}
							checked={value.pitfall.resolved}
							onCheckedChange={(checked) =>
								onChange({
									...value,
									pitfall: { ...value.pitfall, resolved: checked === true },
								})
							}
						/>
						<Label htmlFor={resolvedId}>已解决</Label>
					</div>
				</>
			) : null}
		</div>
	);
}

/**
 * 关联项目下方的说明：公开页会附上该项目当天的提交，只按项目与日期并排展示，
 * 不表示这些提交属于这条笔记。
 */
export function linkedCommitsHint(
	projectId: string | null,
	day: { commit_count: number } | null | undefined,
	published: boolean,
): string | undefined {
	if (!projectId || day === undefined) return undefined;
	const when = published ? "发布当天" : "今天";
	if (!day || day.commit_count === 0) return `${when}还没有提交，之后的提交也会附在公开页上`;
	return `公开页${published ? "附上了" : "会附上"}项目${when}的 ${day.commit_count} 次提交`;
}
