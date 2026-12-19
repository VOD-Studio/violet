import {
	useCreateNote,
	useDeleteNote,
	usePublishNote,
	useSaveNote,
} from "@features/admin-notes/api/mutations";
import { useAdminNote } from "@features/admin-notes/api/queries";
import { NOTE_EDITOR_DISABLED } from "@features/admin-notes/model/editor";
import {
	NOTE_FORM_DEFAULTS,
	type NoteForm,
	noteSchema,
	noteToForm,
	noteToSaveRequest,
	parseTagsText,
} from "@features/admin-notes/model/schema";
import { NOTE_STATUS_LABELS } from "@features/admin-notes/model/types";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { RichTextEditor } from "@features/editor";
import { useTags } from "@features/tags/api/queries";
import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigate } from "@tanstack/react-router";
import {
	Badge,
	Button,
	ConfirmDialog,
	Input,
	iconProps,
	Sheet,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
	Spinner,
	Tag,
} from "@violet/ui";
import { cn } from "cn";
import { ExternalLink, Maximize2, Plus, Tag as TagIcon, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { NoteJournalFields } from "./NoteJournalFields";

interface NoteSheetProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** 待编辑笔记 ID；null 或未指定为新建模式 */
	noteId?: string | null;
}

/**
 * 笔记侧滑抽屉：
 * 在列表页直接唤起，支持快速创建与原位编辑。
 * 正文接入项目成熟的 RichTextEditor（Markdown 格式，自带斜杠命令、格式工具栏、公式/图表/代码块直接渲染）。
 * 编辑态右上角支持一键展开跳转至独立全屏工作台。
 */
export function NoteSheet({ open, onOpenChange, noteId }: NoteSheetProps) {
	const navigate = useNavigate();
	const canManage = useHasPermission("note:manage");
	const isEdit = Boolean(noteId);
	const { data: note, isLoading } = useAdminNote(noteId ?? "", isEdit && open);

	const createNote = useCreateNote();
	const saveNote = useSaveNote(noteId ?? "");
	const publishNote = usePublishNote(noteId ?? "");
	const deleteNote = useDeleteNote(noteId ?? "");

	const [deleteOpen, setDeleteOpen] = useState(false);
	const [tagInput, setTagInput] = useState("");

	const {
		register,
		watch,
		reset,
		getValues,
		setValue,
		control,
		formState: { errors, isDirty },
	} = useForm<NoteForm>({
		resolver: zodResolver(noteSchema),
		defaultValues: NOTE_FORM_DEFAULTS,
	});

	const initializedFor = useRef<string | null | undefined>(undefined);
	useEffect(() => {
		if (!open) {
			initializedFor.current = undefined;
			return;
		}
		const id = noteId ?? null;
		if (initializedFor.current === id || (id !== null && note?.id !== id)) return;
		initializedFor.current = id;
		setTagInput("");
		reset(id !== null && note ? noteToForm(note) : NOTE_FORM_DEFAULTS);
	}, [open, noteId, note, reset]);

	const tagsText = watch("tagsText");
	const journal = watch("journal");
	const currentTags = parseTagsText(tagsText);

	// 推荐常用标签
	const { data: allTags = [] } = useTags();
	const availableTags = useMemo(() => {
		const selected = new Set(currentTags);
		return allTags.filter((t) => !selected.has(t.name)).slice(0, 8);
	}, [allTags, currentTags]);

	const handleAddTag = (raw: string) => {
		const trimmed = raw.trim().replace(/^#/, "");
		if (!trimmed) return;
		if (currentTags.includes(trimmed)) {
			setTagInput("");
			return;
		}
		if (currentTags.length >= 8) return;
		const next = [...currentTags, trimmed];
		setValue("tagsText", next.join(", "), { shouldDirty: true });
		setTagInput("");
	};

	const handleRemoveTag = (target: string) => {
		const next = currentTags.filter((t) => t !== target);
		setValue("tagsText", next.join(", "), { shouldDirty: true });
	};

	const handleSave = async () => {
		if (!canManage || (isEdit && !note)) return;
		const parsed = noteSchema.safeParse(getValues());
		if (!parsed.success) {
			toast.error(parsed.error.issues[0]?.message ?? "表单校验失败");
			return;
		}
		try {
			const request = noteToSaveRequest(parsed.data);
			const saved = isEdit
				? await saveNote.mutateAsync(request)
				: await createNote.mutateAsync(request);
			reset(noteToForm(saved));
			toast.success(isEdit ? "已保存" : "笔记已创建");
			onOpenChange(false);
		} catch (saveError) {
			toast.error(saveError instanceof Error ? saveError.message : "保存失败");
		}
	};

	const handlePublish = async () => {
		if (isDirty) {
			toast.error("有未保存的修改，请先保存再发布");
			return;
		}
		try {
			await publishNote.mutateAsync();
			toast.success("已发布");
			onOpenChange(false);
		} catch (publishError) {
			toast.error(publishError instanceof Error ? publishError.message : "发布失败");
		}
	};

	const handleDelete = async () => {
		try {
			await deleteNote.mutateAsync();
			toast.success("已删除");
			setDeleteOpen(false);
			onOpenChange(false);
		} catch (deleteError) {
			toast.error(deleteError instanceof Error ? deleteError.message : "删除失败");
		}
	};

	const handleOpenFullscreen = () => {
		if (noteId) {
			onOpenChange(false);
			void navigate({ to: "/admin/notes/$id", params: { id: noteId } });
		}
	};

	const saving = createNote.isPending || saveNote.isPending;

	return (
		<Sheet open={open} onOpenChange={onOpenChange}>
			<SheetContent className="[--v-sheet-width:42rem] lg:[--v-sheet-width:48rem]">
				{/* 顶栏头部 */}
				<SheetHeader className="flex-row items-center justify-between border-b border-edge-hairline">
					<div className="flex items-center gap-3">
						<SheetTitle className="text-lg font-semibold tracking-tight">
							{isEdit ? "编辑笔记" : "新建笔记"}
						</SheetTitle>
						{note ? (
							<Badge tone={note.status === "published" ? "ok" : "neutral"}>
								{NOTE_STATUS_LABELS[note.status]}
							</Badge>
						) : null}
					</div>
					<SheetDescription className="sr-only">
						{isEdit ? "编辑笔记内容、属性与标签" : "创建一条新的随手笔记"}
					</SheetDescription>

					{/* 扩展操作：全屏跳转 + 前台预览 */}
					<div className="flex items-center gap-1">
						{note?.status === "published" && (
							<Button
								iconOnly
								variant="ghost"
								size="sm"
								asChild
								aria-label="查看前台公开页"
								title="查看前台公开页"
							>
								<a href={`/journal/${note.id}`} target="_blank" rel="noreferrer">
									<ExternalLink className="size-4" />
								</a>
							</Button>
						)}
						{isEdit && (
							<Button
								iconOnly
								variant="ghost"
								size="sm"
								onClick={handleOpenFullscreen}
								aria-label="展开为全屏独立工作台"
								title="展开为全屏独立工作台"
							>
								<Maximize2 className="size-4" />
							</Button>
						)}
					</div>
				</SheetHeader>

				{/* 中间表单主区 */}
				{isEdit && !note ? (
					<div className="flex flex-1 items-center justify-center">
						{isLoading ? (
							<Spinner
								size={24}
								className="text-muted-foreground"
								aria-hidden="true"
							/>
						) : (
							<p role="alert">无法读取笔记</p>
						)}
					</div>
				) : (
					<div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
						{/* 标题输入 */}
						<div className="space-y-1">
							<Input
								{...register("title")}
								placeholder="无标题笔记（可留空）…"
								aria-label="笔记标题"
								variant="plain"
								classNames={{ control: "px-0" }}
								className={cn(
									"text-xl font-bold tracking-tight placeholder:text-muted-foreground/40 md:text-2xl",
									errors.title && "text-destructive",
								)}
							/>
							{errors.title ? (
								<p className="text-xs text-destructive">{errors.title.message}</p>
							) : null}
						</div>

						<NoteJournalFields
							value={journal}
							onChange={(value) => setValue("journal", value, { shouldDirty: true })}
							publishedAt={note?.status === "published" ? note.published_at : null}
						/>

						{/* 标签选择与输入区 */}
						<div className="border-edge-hairline bg-muted/20 space-y-2.5 rounded-lg border p-3">
							<div className="flex items-center justify-between">
								<span className="text-muted-foreground flex items-center gap-1 font-mono text-xs">
									<TagIcon {...iconProps(14)} />
									标签 ({currentTags.length}/8)
								</span>
							</div>

							{/* 已选标签 */}
							<div className="flex flex-wrap gap-1.5">
								{currentTags.map((t) => (
									<Tag
										key={t}
										size="sm"
										onRemove={() => handleRemoveTag(t)}
										removeLabel={`移除标签 ${t}`}
									>
										#{t}
									</Tag>
								))}
								{currentTags.length === 0 ? (
									<span className="text-xs text-muted-foreground/60">
										暂未指定标签
									</span>
								) : null}
							</div>

							{/* 标签输入框与推荐 */}
							{currentTags.length < 8 && (
								<div className="space-y-2 pt-1">
									<div className="flex items-center gap-1.5">
										<Input
											controlSize="sm"
											value={tagInput}
											onChange={(e) => setTagInput(e.target.value)}
											onKeyDown={(e) => {
												if (e.key === "Enter" || e.key === ",") {
													e.preventDefault();
													handleAddTag(tagInput);
												}
											}}
											placeholder="输入标签名按回车…"
											className="text-xs"
											classNames={{ control: "min-w-0 flex-1" }}
										/>
										<Button
											type="button"
											variant="outline"
											size="sm"
											onClick={() => handleAddTag(tagInput)}
											disabled={!tagInput.trim()}
											className="h-7.5 px-2 text-xs"
										>
											<Plus {...iconProps(12)} /> 添加
										</Button>
									</div>

									{availableTags.length > 0 && (
										<div className="flex flex-wrap items-center gap-1">
											<span className="text-muted-foreground/60 text-[10px] font-mono">
												常用:
											</span>
											{availableTags.map((t) => (
												<button
													key={t.id}
													type="button"
													onClick={() => handleAddTag(t.name)}
													className="text-muted-foreground/70 hover:border-foreground/30 hover:bg-background hover:text-foreground rounded border border-dashed px-1.5 py-0.5 font-mono text-[11px] transition-colors"
												>
													+{t.name}
												</button>
											))}
										</div>
									)}
								</div>
							)}
						</div>

						{/* 正文 Markdown 沉浸式编辑器（RichTextEditor 所见即所得） */}
						<div className="space-y-1">
							<Controller
								control={control}
								name="contentMD"
								render={({ field }) => (
									<RichTextEditor
										key={noteId ?? "new"}
										value={field.value}
										onChange={field.onChange}
										contentType="markdown"
										disabledFeatures={NOTE_EDITOR_DISABLED}
										autoGrow
										placeholder="开始书写笔记，支持 Markdown、代码块、公式与图表，输入 / 呼出命令菜单…"
										minHeight={340}
										className="overflow-hidden rounded-lg shadow-2xs"
									/>
								)}
							/>
							{errors.contentMD ? (
								<p className="mt-1 text-xs text-destructive">
									{errors.contentMD.message}
								</p>
							) : null}
						</div>
					</div>
				)}

				{/* 底部操作条 */}
				<SheetFooter className="border-edge-hairline bg-background/80 flex flex-row items-center justify-between gap-2 border-t px-6 py-3.5 backdrop-blur">
					<div>
						{canManage && isEdit ? (
							<>
								<Button
									type="button"
									variant="ghost"
									size="sm"
									className="text-destructive hover:bg-destructive/10 hover:text-destructive"
									disabled={deleteNote.isPending || saving}
									onClick={() => setDeleteOpen(true)}
								>
									<Trash2 className="size-4" />
									删除
								</Button>
								<ConfirmDialog
									open={deleteOpen}
									onOpenChange={setDeleteOpen}
									onConfirm={() => void handleDelete()}
									title="删除笔记"
									description="物理删除且不可恢复，确定继续？"
									confirmLabel="删除"
									loading={deleteNote.isPending}
								/>
							</>
						) : null}
					</div>

					<div className="flex items-center gap-2">
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() => onOpenChange(false)}
						>
							取消
						</Button>

						{canManage && isEdit && note?.status === "draft" && (
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={saving}
								loading={publishNote.isPending}
								onClick={() => void handlePublish()}
							>
								发布
							</Button>
						)}

						{canManage && (
							<Button
								type="button"
								size="sm"
								disabled={isEdit && !note}
								loading={saving}
								onClick={() => void handleSave()}
							>
								{isEdit ? "保存" : "创建"}
							</Button>
						)}
					</div>
				</SheetFooter>
			</SheetContent>
		</Sheet>
	);
}
