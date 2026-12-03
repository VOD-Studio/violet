import {
	closestCenter,
	DndContext,
	type DragEndEvent,
	KeyboardSensor,
	PointerSensor,
	useSensor,
	useSensors,
} from "@dnd-kit/core";
import {
	arrayMove,
	SortableContext,
	sortableKeyboardCoordinates,
	useSortable,
	verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { exportMyResumeJSON } from "@entities/resume/api/client";
import { useMyResume, usePublishMyResume, useSaveMyResume } from "@entities/resume/api/queries";
import {
	applyResumePrivacyMask,
	createEmptySection,
	createEmptySectionItem,
	createLocalResumeId,
	RESUME_SECTION_TYPE_LABELS,
	resumeErrorMessage,
} from "@entities/resume/model/helpers";
import type {
	ResumeDocument,
	ResumeFontScale,
	ResumePaperSize,
	ResumeSection,
	ResumeSectionItem,
	ResumeSectionType,
	ResumeThemeConfig,
} from "@entities/resume/model/types";
import { ResumeDocumentView } from "@entities/resume/ui/ResumeDocumentView";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { ApiError } from "@shared/api/error";
import { Link } from "@tanstack/react-router";
import {
	Badge,
	Button,
	Card,
	Checkbox,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Empty,
	Input,
	PageShell,
	Skeleton,
	Switch,
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
	Textarea,
} from "@violet/ui";
import {
	ArrowLeft,
	Download,
	Eye,
	EyeOff,
	FolderGit2,
	Globe,
	GripVertical,
	History,
	Plus,
	Save,
	Send,
	Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { PrimarySettingsDialog } from "./PrimarySettingsDialog";
import { ProjectImportDialog } from "./ProjectImportDialog";
import { RevisionsDrawer } from "./RevisionsDrawer";

const ACCENT_PRESETS = ["#18181b", "#1d4ed8", "#0f766e", "#b45309", "#9f1239", "#4338ca"];

interface SortableSectionCardProps {
	section: ResumeSection;
	onChange: (updated: ResumeSection) => void;
	onRemove: () => void;
	onOpenProjectImport: () => void;
}

function SortableSectionCard({
	section,
	onChange,
	onRemove,
	onOpenProjectImport,
}: SortableSectionCardProps) {
	const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
		id: section.id,
	});
	const [expanded, setExpanded] = useState(true);

	const style = {
		transform: CSS.Transform.toString(transform),
		transition,
		opacity: isDragging ? 0.65 : 1,
	};

	const updateItem = (
		itemId: string,
		updater: (item: ResumeSectionItem) => ResumeSectionItem,
	) => {
		onChange({
			...section,
			items: section.items.map((it) => (it.id === itemId ? updater(it) : it)),
		});
	};

	const removeItem = (itemId: string) => {
		onChange({
			...section,
			items: section.items.filter((it) => it.id !== itemId),
		});
	};

	const addItem = () => {
		onChange({
			...section,
			items: [...section.items, createEmptySectionItem()],
		});
		setExpanded(true);
	};

	return (
		<Card ref={setNodeRef} style={style} className="overflow-hidden">
			<div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-3 py-2.5">
				<div className="flex min-w-0 flex-1 items-center gap-2">
					<button
						type="button"
						className="cursor-grab rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground active:cursor-grabbing"
						aria-label={`拖拽排序区块 ${section.title}`}
						{...attributes}
						{...listeners}
					>
						<GripVertical className="size-4" />
					</button>
					<Input
						value={section.title}
						onChange={(e) => onChange({ ...section, title: e.target.value })}
						className="h-8 max-w-52 bg-background font-medium text-sm"
						aria-label="区块标题"
					/>
					<Badge tone="neutral" className="shrink-0 font-mono text-[11px]">
						{RESUME_SECTION_TYPE_LABELS[section.type]}
					</Badge>
				</div>

				<div className="flex items-center gap-1.5">
					<Button
						size="sm"
						variant="ghost"
						title={section.visible ? "当前对外可见，点击隐藏" : "当前已隐藏，点击显示"}
						onClick={() => onChange({ ...section, visible: !section.visible })}
					>
						{section.visible ? (
							<Eye className="size-3.5" />
						) : (
							<EyeOff className="size-3.5" />
						)}
					</Button>
					<Button size="sm" variant="ghost" onClick={() => setExpanded((v) => !v)}>
						{expanded ? "收起" : `展开 (${section.items.length})`}
					</Button>
					<Button
						size="sm"
						variant="ghost"
						aria-label={`删除区块 ${section.title}`}
						onClick={onRemove}
					>
						<Trash2 className="size-3.5 text-destructive" />
					</Button>
				</div>
			</div>

			{expanded && (
				<div className="space-y-3 p-3.5">
					{section.items.length === 0 ? (
						<p className="py-3 text-center text-xs text-muted-foreground">
							该区块暂无条目，点击下方按钮添加。
						</p>
					) : (
						section.items.map((item, idx) => (
							<div
								key={item.id}
								className="space-y-2.5 rounded-lg border bg-background p-3"
							>
								<div className="flex items-center justify-between gap-2">
									<span className="font-mono text-xs text-muted-foreground">
										#{idx + 1}
										{item.source_repo ? ` · GitHub: ${item.source_repo}` : ""}
										{item.source_project_id ? " · 站内项目快照" : ""}
									</span>
									<div className="flex items-center gap-2">
										<label
											htmlFor={`item-visible-${item.id}`}
											className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground"
										>
											<Switch
												id={`item-visible-${item.id}`}
												checked={item.visible}
												onCheckedChange={(v) =>
													updateItem(item.id, (it) => ({
														...it,
														visible: v,
													}))
												}
											/>
											<span>{item.visible ? "展示" : "隐藏"}</span>
										</label>
										<Button
											size="sm"
											variant="ghost"
											aria-label="删除条目"
											onClick={() => removeItem(item.id)}
										>
											<Trash2 className="size-3.5 text-destructive" />
										</Button>
									</div>
								</div>

								<div className="grid gap-2.5 sm:grid-cols-2">
									<Input
										placeholder={
											section.type === "skills"
												? "技能分组名（如 后端与架构）"
												: section.type === "education"
													? "学校名称"
													: "主标题（公司 / 项目名）"
										}
										value={item.title}
										onChange={(e) =>
											updateItem(item.id, (it) => ({
												...it,
												title: e.target.value,
											}))
										}
									/>
									{section.type !== "skills" && (
										<Input
											placeholder={
												section.type === "education"
													? "专业 · 学历（如 计算机本科）"
													: "副标题（职位 / 角色）"
											}
											value={item.subtitle}
											onChange={(e) =>
												updateItem(item.id, (it) => ({
													...it,
													subtitle: e.target.value,
												}))
											}
										/>
									)}
								</div>

								{section.type !== "skills" && (
									<div className="grid gap-2.5 sm:grid-cols-3">
										<Input
											placeholder="起始时间（如 2023-04）"
											value={item.start_date ?? ""}
											onChange={(e) =>
												updateItem(item.id, (it) => ({
													...it,
													start_date: e.target.value,
												}))
											}
										/>
										<Input
											placeholder="结束时间（如 2025-12）"
											disabled={Boolean(item.is_current)}
											value={item.is_current ? "" : (item.end_date ?? "")}
											onChange={(e) =>
												updateItem(item.id, (it) => ({
													...it,
													end_date: e.target.value,
												}))
											}
										/>
										<label
											htmlFor={`item-current-${item.id}`}
											className="flex cursor-pointer items-center gap-2 rounded-md border px-3 text-xs"
										>
											<Checkbox
												id={`item-current-${item.id}`}
												checked={Boolean(item.is_current)}
												onCheckedChange={(checked) =>
													updateItem(item.id, (it) => ({
														...it,
														is_current: Boolean(checked),
														end_date: checked ? "" : it.end_date,
													}))
												}
											/>
											<span>至今</span>
										</label>
									</div>
								)}

								{section.type !== "skills" && (
									<div className="grid gap-2.5 sm:grid-cols-2">
										<Input
											placeholder="地点（可选）"
											value={item.location ?? ""}
											onChange={(e) =>
												updateItem(item.id, (it) => ({
													...it,
													location: e.target.value,
												}))
											}
										/>
										<Input
											placeholder="相关链接 https://...（可选）"
											value={item.url ?? ""}
											onChange={(e) =>
												updateItem(item.id, (it) => ({
													...it,
													url: e.target.value,
												}))
											}
										/>
									</div>
								)}

								<Input
									placeholder={
										section.type === "skills"
											? "技能关键词，用英文或中文逗号分隔（如 Go, TypeScript, PostgreSQL）"
											: "技术栈 / 标签，用逗号分隔（可选）"
									}
									value={(item.tags ?? []).join(", ")}
									onChange={(e) => {
										const tags = e.target.value
											.split(/[,，]/)
											.map((s) => s.trim())
											.filter(Boolean);
										updateItem(item.id, (it) => ({ ...it, tags }));
									}}
								/>

								<Textarea
									rows={section.type === "skills" ? 2 : 3}
									placeholder="支持安全 Markdown 子集：- 列表要点、**加粗重点**、`技术词`、[链接](https://...)"
									value={item.description_md}
									onChange={(e) =>
										updateItem(item.id, (it) => ({
											...it,
											description_md: e.target.value,
										}))
									}
								/>
							</div>
						))
					)}

					<div className="flex flex-wrap items-center gap-2 pt-1">
						<Button size="sm" variant="secondary" onClick={addItem}>
							<Plus className="size-3.5" />
							添加条目
						</Button>
						{section.type === "projects" && (
							<Button size="sm" variant="outline" onClick={onOpenProjectImport}>
								<FolderGit2 className="size-3.5" />
								从站内项目 / GitHub 导入
							</Button>
						)}
					</div>
				</div>
			)}
		</Card>
	);
}

/**
 * 分栏简历编辑器（/resumes/$id）。
 *
 * 左侧为结构化表单与拖拽区块管理，右侧为与公开页同源的 A4 实时预览。
 */
export function ResumeEditorPage({ resumeId }: { resumeId: string }) {
	const canManageSelf = useHasPermission("resume:self");
	const detailQuery = useMyResume(resumeId, canManageSelf);
	const saveMutation = useSaveMyResume(resumeId);
	const publishMutation = usePublishMyResume(resumeId);

	const [title, setTitle] = useState("");
	const [locale, setLocale] = useState("zh-CN");
	const [themeConfig, setThemeConfig] = useState<ResumeThemeConfig>({
		accent_color: "#18181b",
		font_scale: "normal",
		paper_size: "A4",
		page_margin_mm: 14,
	});
	const [doc, setDoc] = useState<ResumeDocument | null>(null);
	const [dirty, setDirty] = useState(false);

	const [previewMode, setPreviewMode] = useState<"draft" | "public-masked">("draft");
	const [showPageGuide, setShowPageGuide] = useState(true);
	const [publishOpen, setPublishOpen] = useState(false);
	const [publishNote, setPublishNote] = useState("");
	const [primaryOpen, setPrimaryOpen] = useState(false);
	const [revisionsOpen, setRevisionsOpen] = useState(false);
	const [importTargetSectionId, setImportTargetSectionId] = useState<string | null>(null);
	const [addSectionType, setAddSectionType] = useState<ResumeSectionType>("experience");

	const sensors = useSensors(
		useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
		useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
	);

	const remote = detailQuery.data;

	useEffect(() => {
		if (!remote) return;
		setTitle(remote.title);
		setLocale(remote.locale);
		setThemeConfig(remote.theme_config);
		setDoc(remote.draft_doc);
		setDirty(false);
	}, [remote]);

	const previewDoc = useMemo(() => {
		if (!doc) return null;
		if (previewMode === "public-masked" && remote) {
			return applyResumePrivacyMask(doc, remote.public_privacy_mask);
		}
		return doc;
	}, [doc, previewMode, remote]);

	if (!canManageSelf) {
		return (
			<PageShell className="max-w-3xl py-16">
				<Empty
					title="暂无个人简历编辑权限"
					description="当前账号未具备 resume:self 权限，请联系管理员。"
				/>
			</PageShell>
		);
	}

	if (detailQuery.isLoading || !remote || !doc || !previewDoc) {
		return (
			<PageShell className="max-w-7xl space-y-4">
				<Skeleton className="h-12 w-full" />
				<div className="grid gap-6 lg:grid-cols-2">
					<Skeleton className="h-140 w-full" />
					<Skeleton className="h-140 w-full" />
				</div>
			</PageShell>
		);
	}

	if (detailQuery.isError) {
		return (
			<PageShell className="max-w-3xl py-16">
				<Empty
					title="无法加载简历"
					description={resumeErrorMessage(detailQuery.error, "简历不存在或无访问权限")}
				/>
			</PageShell>
		);
	}

	const updateDoc = (updater: (prev: ResumeDocument) => ResumeDocument) => {
		setDoc((prev) => (prev ? updater(prev) : prev));
		setDirty(true);
	};

	const handleSave = async (): Promise<number | null> => {
		try {
			const updated = await saveMutation.mutateAsync({
				expected_version: remote.version,
				title,
				locale,
				template_id: remote.template_id,
				theme_config: themeConfig,
				draft_doc: doc,
			});
			setDirty(false);
			toast.success("工作稿已保存");
			return updated.version;
		} catch (err) {
			if (err instanceof ApiError && err.status === 409) {
				toast.error("简历已在其他窗口修改（版本冲突），请点击重新载入后再保存");
			} else {
				toast.error(resumeErrorMessage(err, "保存工作稿失败"));
			}
			return null;
		}
	};

	const handlePublish = async () => {
		let versionToPublish = remote.version;
		if (dirty) {
			const savedVersion = await handleSave();
			if (savedVersion === null) return;
			versionToPublish = savedVersion;
		}
		try {
			await publishMutation.mutateAsync({
				expected_version: versionToPublish,
				note: publishNote.trim(),
			});
			setPublishOpen(false);
			setPublishNote("");
			toast.success("发布成功，已生成新的历史快照");
		} catch (err) {
			toast.error(resumeErrorMessage(err, "发布失败"));
		}
	};

	const handleExportJSON = async () => {
		try {
			const exported = await exportMyResumeJSON(remote.id, "draft");
			const blob = new Blob([JSON.stringify(exported, null, 2)], {
				type: "application/json;charset=utf-8",
			});
			const url = URL.createObjectURL(blob);
			const a = document.createElement("a");
			a.href = url;
			a.download = `${(title || "resume").replace(/[\\/:*?"<>|]/g, "_")}.resume.json`;
			a.click();
			URL.revokeObjectURL(url);
			toast.success("已导出 JSON 备份");
		} catch (err) {
			toast.error(resumeErrorMessage(err, "导出失败"));
		}
	};

	const handleSectionDragEnd = (event: DragEndEvent) => {
		const { active, over } = event;
		if (!over || active.id === over.id) return;
		updateDoc((prev) => {
			const oldIdx = prev.sections.findIndex((s) => s.id === active.id);
			const newIdx = prev.sections.findIndex((s) => s.id === over.id);
			if (oldIdx < 0 || newIdx < 0) return prev;
			return { ...prev, sections: arrayMove(prev.sections, oldIdx, newIdx) };
		});
	};

	const editorForm = (
		<div className="space-y-5 p-1">
			{/* 基本信息 */}
			<Card className="space-y-3 p-4">
				<h2 className="font-semibold text-sm">基本信息</h2>
				<div className="grid gap-3 sm:grid-cols-2">
					<Input
						placeholder="姓名（发布前必填）"
						value={doc.basics.name}
						onChange={(e) =>
							updateDoc((p) => ({
								...p,
								basics: { ...p.basics, name: e.target.value },
							}))
						}
					/>
					<Input
						placeholder="求职意向 / 职业头衔"
						value={doc.basics.headline}
						onChange={(e) =>
							updateDoc((p) => ({
								...p,
								basics: { ...p.basics, headline: e.target.value },
							}))
						}
					/>
					<Input
						placeholder="联系邮箱"
						value={doc.basics.email}
						onChange={(e) =>
							updateDoc((p) => ({
								...p,
								basics: { ...p.basics, email: e.target.value },
							}))
						}
					/>
					<Input
						placeholder="联系电话（公开主简历默认脱敏隐藏）"
						value={doc.basics.phone}
						onChange={(e) =>
							updateDoc((p) => ({
								...p,
								basics: { ...p.basics, phone: e.target.value },
							}))
						}
					/>
					<Input
						placeholder="所在城市 / 远程偏好"
						value={doc.basics.location}
						onChange={(e) =>
							updateDoc((p) => ({
								...p,
								basics: { ...p.basics, location: e.target.value },
							}))
						}
					/>
					<Input
						placeholder="个人主页 https://..."
						value={doc.basics.website}
						onChange={(e) =>
							updateDoc((p) => ({
								...p,
								basics: { ...p.basics, website: e.target.value },
							}))
						}
					/>
				</div>

				<Input
					placeholder="本站头像路径（可选，仅允许 /uploads/...）"
					value={doc.basics.avatar_url ?? ""}
					onChange={(e) =>
						updateDoc((p) => ({
							...p,
							basics: { ...p.basics, avatar_url: e.target.value },
						}))
					}
				/>

				{/* 外部链接 */}
				<div className="space-y-2 pt-1">
					<div className="flex items-center justify-between">
						<span className="text-xs font-medium text-muted-foreground">
							社交与作品链接
						</span>
						<Button
							size="sm"
							variant="ghost"
							onClick={() =>
								updateDoc((p) => ({
									...p,
									basics: {
										...p.basics,
										links: [
											...(p.basics.links ?? []),
											{ id: createLocalResumeId("link"), label: "", url: "" },
										],
									},
								}))
							}
						>
							<Plus className="size-3.5" />
							添加链接
						</Button>
					</div>
					{(doc.basics.links ?? []).map((link) => (
						<div key={link.id} className="flex items-center gap-2">
							<Input
								className="max-w-36"
								placeholder="标签（如 GitHub）"
								value={link.label}
								onChange={(e) =>
									updateDoc((p) => ({
										...p,
										basics: {
											...p.basics,
											links: p.basics.links.map((l) =>
												l.id === link.id
													? { ...l, label: e.target.value }
													: l,
											),
										},
									}))
								}
							/>
							<Input
								placeholder="https://..."
								value={link.url}
								onChange={(e) =>
									updateDoc((p) => ({
										...p,
										basics: {
											...p.basics,
											links: p.basics.links.map((l) =>
												l.id === link.id
													? { ...l, url: e.target.value }
													: l,
											),
										},
									}))
								}
							/>
							<Button
								size="sm"
								variant="ghost"
								aria-label="移除链接"
								onClick={() =>
									updateDoc((p) => ({
										...p,
										basics: {
											...p.basics,
											links: p.basics.links.filter((l) => l.id !== link.id),
										},
									}))
								}
							>
								<Trash2 className="size-3.5 text-destructive" />
							</Button>
						</div>
					))}
				</div>

				<div className="space-y-1.5">
					<label
						htmlFor="resume-summary-md"
						className="text-xs font-medium text-muted-foreground"
					>
						个人简介（安全 Markdown 子集）
					</label>
					<Textarea
						id="resume-summary-md"
						rows={3}
						placeholder="概括你的核心优势、技术方向与代表成果..."
						value={doc.basics.summary_md}
						onChange={(e) =>
							updateDoc((p) => ({
								...p,
								basics: { ...p.basics, summary_md: e.target.value },
							}))
						}
					/>
				</div>
			</Card>

			{/* 排版主题配置 */}
			<Card className="space-y-3 p-4">
				<h2 className="font-semibold text-sm">排版与 A4 页面设置</h2>
				<div className="grid gap-3 sm:grid-cols-3">
					<div className="space-y-1">
						<span className="text-xs text-muted-foreground">字号档位</span>
						<select
							value={themeConfig.font_scale}
							onChange={(e) => {
								setThemeConfig((p) => ({
									...p,
									font_scale: e.target.value as ResumeFontScale,
								}));
								setDirty(true);
							}}
							className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
						>
							<option value="compact">紧凑 (compact)</option>
							<option value="normal">标准 (normal)</option>
							<option value="relaxed">舒展 (relaxed)</option>
						</select>
					</div>
					<div className="space-y-1">
						<span className="text-xs text-muted-foreground">纸张规格</span>
						<select
							value={themeConfig.paper_size}
							onChange={(e) => {
								setThemeConfig((p) => ({
									...p,
									paper_size: e.target.value as ResumePaperSize,
								}));
								setDirty(true);
							}}
							className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
						>
							<option value="A4">A4 (210×297mm)</option>
							<option value="Letter">US Letter</option>
						</select>
					</div>
					<div className="space-y-1">
						<span className="text-xs text-muted-foreground">
							页边距 ({themeConfig.page_margin_mm}mm)
						</span>
						<Input
							type="number"
							min={8}
							max={24}
							value={themeConfig.page_margin_mm}
							onChange={(e) => {
								const v = Number(e.target.value);
								if (!Number.isNaN(v)) {
									setThemeConfig((p) => ({ ...p, page_margin_mm: v }));
									setDirty(true);
								}
							}}
						/>
					</div>
				</div>
				<div className="flex flex-wrap items-center gap-2 pt-1">
					<span className="text-xs text-muted-foreground">强调色：</span>
					{ACCENT_PRESETS.map((hex) => (
						<button
							key={hex}
							type="button"
							aria-label={`选择强调色 ${hex}`}
							className={`size-6 rounded-full border-2 transition-transform ${
								themeConfig.accent_color.toLowerCase() === hex
									? "scale-110 border-foreground"
									: "border-transparent"
							}`}
							style={{ backgroundColor: hex }}
							onClick={() => {
								setThemeConfig((p) => ({ ...p, accent_color: hex }));
								setDirty(true);
							}}
						/>
					))}
					<Input
						className="ml-2 h-8 w-28 font-mono text-xs"
						value={themeConfig.accent_color}
						onChange={(e) => {
							setThemeConfig((p) => ({ ...p, accent_color: e.target.value }));
							setDirty(true);
						}}
					/>
				</div>
			</Card>

			{/* 拖拽排序的区块列表 */}
			<div className="space-y-3">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<h2 className="font-semibold text-sm">内容区块（拖拽手柄调整顺序）</h2>
					<div className="flex items-center gap-2">
						<select
							value={addSectionType}
							onChange={(e) => setAddSectionType(e.target.value as ResumeSectionType)}
							className="h-8 rounded-md border border-input bg-background px-2 text-xs"
						>
							{(Object.keys(RESUME_SECTION_TYPE_LABELS) as ResumeSectionType[]).map(
								(t) => (
									<option key={t} value={t}>
										{RESUME_SECTION_TYPE_LABELS[t]}
									</option>
								),
							)}
						</select>
						<Button
							size="sm"
							variant="secondary"
							onClick={() =>
								updateDoc((p) => ({
									...p,
									sections: [...p.sections, createEmptySection(addSectionType)],
								}))
							}
						>
							<Plus className="size-3.5" />
							新增区块
						</Button>
					</div>
				</div>

				<DndContext
					sensors={sensors}
					collisionDetection={closestCenter}
					onDragEnd={handleSectionDragEnd}
				>
					<SortableContext
						items={doc.sections.map((s) => s.id)}
						strategy={verticalListSortingStrategy}
					>
						<div className="space-y-3">
							{doc.sections.map((sec) => (
								<SortableSectionCard
									key={sec.id}
									section={sec}
									onChange={(updated) =>
										updateDoc((p) => ({
											...p,
											sections: p.sections.map((s) =>
												s.id === sec.id ? updated : s,
											),
										}))
									}
									onRemove={() =>
										updateDoc((p) => ({
											...p,
											sections: p.sections.filter((s) => s.id !== sec.id),
										}))
									}
									onOpenProjectImport={() => setImportTargetSectionId(sec.id)}
								/>
							))}
						</div>
					</SortableContext>
				</DndContext>
			</div>
		</div>
	);

	const previewPane = (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2">
				<div className="flex items-center gap-1.5">
					<Button
						size="sm"
						variant={previewMode === "draft" ? "primary" : "ghost"}
						onClick={() => setPreviewMode("draft")}
					>
						工作稿完整视角
					</Button>
					<Button
						size="sm"
						variant={previewMode === "public-masked" ? "primary" : "ghost"}
						onClick={() => setPreviewMode("public-masked")}
					>
						公开脱敏视角
					</Button>
				</div>
				<label
					htmlFor="resume-page-guide-switch"
					className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground"
				>
					<Switch
						id="resume-page-guide-switch"
						checked={showPageGuide}
						onCheckedChange={setShowPageGuide}
					/>
					<span>A4 分页参考线</span>
				</label>
			</div>

			<div className="overflow-x-auto rounded-xl border bg-muted/40 p-4">
				<ResumeDocumentView
					document={previewDoc}
					templateId={remote.template_id}
					themeConfig={themeConfig}
					locale={locale}
					showPageBreakGuide={showPageGuide}
				/>
			</div>
		</div>
	);

	return (
		<PageShell className="max-w-360 space-y-4">
			{/* 顶部操作工具栏 */}
			<div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
				<div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
					<Button variant="ghost" size="sm" asChild>
						<Link to="/resumes">
							<ArrowLeft className="size-4" />
							返回列表
						</Link>
					</Button>
					<Input
						className="h-9 max-w-64 font-semibold"
						value={title}
						onChange={(e) => {
							setTitle(e.target.value);
							setDirty(true);
						}}
						aria-label="简历管理标题"
					/>
					<select
						value={locale}
						onChange={(e) => {
							setLocale(e.target.value);
							setDirty(true);
						}}
						className="h-9 rounded-md border border-input bg-background px-2 text-xs"
						aria-label="语言版本"
					>
						<option value="zh-CN">zh-CN</option>
						<option value="en-US">en-US</option>
					</select>
					<div className="flex items-center gap-1.5">
						{remote.is_primary_public && <Badge tone="accent">公开主简历</Badge>}
						{remote.is_published ? (
							<Badge tone="ok">已发布</Badge>
						) : (
							<Badge tone="neutral">草稿</Badge>
						)}
						{dirty && <Badge tone="warning">未保存</Badge>}
					</div>
				</div>

				<div className="flex flex-wrap items-center gap-2">
					<Button variant="ghost" size="sm" onClick={() => setRevisionsOpen(true)}>
						<History className="size-4" />
						历史快照
					</Button>
					<Button variant="ghost" size="sm" onClick={handleExportJSON}>
						<Download className="size-4" />
						导出 JSON
					</Button>
					<Button variant="secondary" size="sm" onClick={() => setPrimaryOpen(true)}>
						<Globe className="size-4" />
						公开与脱敏
					</Button>
					<Button
						variant="secondary"
						size="sm"
						disabled={saveMutation.isPending}
						onClick={() => void handleSave()}
					>
						<Save className="size-4" />
						{saveMutation.isPending ? "保存中..." : "保存草稿"}
					</Button>
					<Button size="sm" onClick={() => setPublishOpen(true)}>
						<Send className="size-4" />
						发布版本
					</Button>
				</div>
			</div>

			{/* 桌面端双栏 / 移动端 Tab */}
			<div className="lg:hidden">
				<Tabs defaultValue="edit">
					<TabsList className="grid w-full grid-cols-2">
						<TabsTrigger value="edit">内容编辑</TabsTrigger>
						<TabsTrigger value="preview">A4 实时预览</TabsTrigger>
					</TabsList>
					<TabsContent value="edit" className="mt-4">
						{editorForm}
					</TabsContent>
					<TabsContent value="preview" className="mt-4">
						{previewPane}
					</TabsContent>
				</Tabs>
			</div>

			<div className="hidden items-start gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
				<div className="max-h-[calc(100vh-11rem)] overflow-y-auto pr-1">{editorForm}</div>
				<div className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto">
					{previewPane}
				</div>
			</div>

			{/* 发布确认弹窗 */}
			<Dialog open={publishOpen} onOpenChange={setPublishOpen}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>发布新版本</DialogTitle>
						<DialogDescription>
							发布前会自动保存未保存的工作稿，校验完整性后冻结为公开快照并写入历史版本列表。
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-2 py-2">
						<label htmlFor="publish-note" className="text-sm font-medium">
							版本说明（可选）
						</label>
						<Input
							id="publish-note"
							placeholder="例如：补充 2026 年项目量化成果"
							value={publishNote}
							onChange={(e) => setPublishNote(e.target.value)}
						/>
					</div>
					<DialogFooter>
						<Button variant="secondary" onClick={() => setPublishOpen(false)}>
							取消
						</Button>
						<Button disabled={publishMutation.isPending} onClick={handlePublish}>
							{publishMutation.isPending ? "发布中..." : "确认发布"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<PrimarySettingsDialog
				resume={remote}
				open={primaryOpen}
				onOpenChange={setPrimaryOpen}
			/>

			<RevisionsDrawer
				resumeId={remote.id}
				currentVersion={remote.version}
				open={revisionsOpen}
				onOpenChange={setRevisionsOpen}
				onRestored={() => {
					void detailQuery.refetch();
				}}
			/>

			<ProjectImportDialog
				open={Boolean(importTargetSectionId)}
				onOpenChange={(open) => {
					if (!open) setImportTargetSectionId(null);
				}}
				onImport={(importedItem) => {
					if (!importTargetSectionId) return;
					updateDoc((p) => ({
						...p,
						sections: p.sections.map((s) =>
							s.id === importTargetSectionId
								? { ...s, items: [...s.items, importedItem] }
								: s,
						),
					}));
				}}
			/>
		</PageShell>
	);
}
