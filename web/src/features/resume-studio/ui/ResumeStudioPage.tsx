import { exportMyResumeJSON } from "@entities/resume/api/client";
import {
	useCloneMyResume,
	useCreateMyResume,
	useDeleteMyResume,
	useImportMyResumeJSON,
	useMyResumeQuota,
	useMyResumes,
} from "@entities/resume/api/queries";
import { getResumeTemplateName, resumeErrorMessage } from "@entities/resume/model/helpers";
import type { ResumeExportJSONDTO, ResumeSummaryDTO } from "@entities/resume/model/types";
import { ResumePaper } from "@entities/resume/ui/ResumeDocumentView";
import { useMe } from "@features/auth/api/queries";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { Link, useNavigate } from "@tanstack/react-router";
import {
	Button,
	ConfirmDialog,
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
	Empty,
	PageShell,
	Skeleton,
} from "@violet/ui";
import {
	Check,
	Copy,
	Download,
	FilePlus2,
	Globe,
	Link2,
	MoreHorizontal,
	Pencil,
	Plus,
	Trash2,
	Upload,
} from "lucide-react";
import { type ChangeEvent, useRef, useState } from "react";
import { toast } from "sonner";

function triggerJSONDownload(filename: string, data: ResumeExportJSONDTO) {
	const blob = new Blob([JSON.stringify(data, null, 2)], {
		type: "application/json;charset=utf-8",
	});
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = filename;
	a.click();
	URL.revokeObjectURL(url);
}

function formatShortDate(iso: string): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return "";
	const now = new Date();
	const sameDay =
		d.getFullYear() === now.getFullYear() &&
		d.getMonth() === now.getMonth() &&
		d.getDate() === now.getDate();
	if (sameDay) {
		return `今天 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
	}
	return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

interface ParsedImportPreview {
	filename: string;
	sizeLabel: string;
	payload: ResumeExportJSONDTO;
	sectionCount: number;
	itemCount: number;
	templateName: string;
}

interface ResumePaperCardProps {
	item: ResumeSummaryDTO;
	onClone: (item: ResumeSummaryDTO) => void;
	onExportJSON: (item: ResumeSummaryDTO) => void;
	onRequestDelete: (item: ResumeSummaryDTO) => void;
}

function ResumePaperCard({ item, onClone, onExportJSON, onRequestDelete }: ResumePaperCardProps) {
	const [pageCount, setPageCount] = useState(1);
	const [menuOpen, setMenuOpen] = useState(false);

	const statusText = !item.is_published
		? "草稿，未发布"
		: item.has_unpublished_changes
			? "已发布 · 有未发布修改"
			: "已发布";
	const statusTone = !item.is_published
		? "text-muted-foreground"
		: item.has_unpublished_changes
			? "text-warning"
			: "text-success";

	return (
		<article className="relative flex w-[238px] flex-col gap-3">
			<div className="relative w-[238px]">
				{pageCount > 1 && (
					<span
						aria-hidden="true"
						className="rp-sheet-surface pointer-events-none absolute top-[6px] left-[6px] z-0 h-[337px] w-[238px] rounded-[3px]"
					/>
				)}

				<Link
					to="/resumes/$id"
					params={{ id: item.id }}
					aria-label={`编辑「${item.title}」，${pageCount} 页`}
					className="rp-sheet-surface relative z-10 block h-[337px] w-[238px] overflow-hidden rounded-[3px] ring-1 ring-border/50 transition-shadow duration-200 hover:shadow-md hover:ring-foreground/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
				>
					{item.is_primary_public && (
						<span className="rp-sheet-badge absolute top-2.5 left-2.5 z-20 inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs backdrop-blur-sm">
							<Globe className="size-3" />
							公开主简历
						</span>
					)}

					<div className="pointer-events-none select-none">
						<ResumePaper
							document={item.draft_doc}
							templateId={item.template_id}
							themeConfig={item.theme_config}
							locale={item.locale}
							zoom={0.3}
							flat
							firstPageOnly
							onPaginationChange={(info) => {
								if (info.count !== pageCount) setPageCount(info.count);
							}}
						/>
					</div>

					<span className="rp-sheet-badge absolute right-2 bottom-2 z-20 inline-flex h-5 items-center rounded-full px-2 font-mono text-[11px]">
						{pageCount} 页
					</span>
				</Link>
			</div>

			<div className="flex w-[238px] flex-col gap-1">
				<div className="flex items-center justify-between gap-1.5">
					<h3 className="min-w-0 flex-1 truncate font-semibold text-base leading-snug">
						<Link
							to="/resumes/$id"
							params={{ id: item.id }}
							className="transition-colors hover:text-primary"
						>
							{item.title}
						</Link>
					</h3>
					<DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
						<DropdownMenuTrigger asChild>
							<Button
								variant="ghost"
								size="sm"
								aria-label={`「${item.title}」的更多操作`}
								className={`size-7 shrink-0 p-0 text-muted-foreground hover:text-foreground ${
									menuOpen ? "bg-muted text-foreground" : ""
								}`}
							>
								<MoreHorizontal className="size-4" />
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end" className="w-44">
							<DropdownMenuItem asChild>
								<Link to="/resumes/$id" params={{ id: item.id }}>
									<Pencil className="mr-2 size-4" />
									编辑
								</Link>
							</DropdownMenuItem>
							<DropdownMenuItem asChild>
								<Link
									to="/resumes/$id"
									params={{ id: item.id }}
									search={{ mode: "share" }}
								>
									<Link2 className="mr-2 size-4" />
									分享与公开
								</Link>
							</DropdownMenuItem>
							<DropdownMenuItem onClick={() => onClone(item)}>
								<Copy className="mr-2 size-4" />
								复制为草稿
							</DropdownMenuItem>
							<DropdownMenuItem onClick={() => onExportJSON(item)}>
								<Download className="mr-2 size-4" />
								导出 JSON
							</DropdownMenuItem>
							<DropdownMenuSeparator />
							<DropdownMenuItem
								disabled={item.is_primary_public}
								className="text-destructive focus:text-destructive"
								onClick={() => onRequestDelete(item)}
							>
								<Trash2 className="mr-2 size-4" />
								{item.is_primary_public ? "主简历不可删除" : "删除"}
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				</div>
				<span className={`inline-flex items-center gap-1.5 text-xs ${statusTone}`}>
					<span className="size-1.5 rounded-full bg-current" />
					{statusText}
				</span>
				<span className="text-xs text-muted-foreground">
					{getResumeTemplateName(item.template_id)} · {formatShortDate(item.updated_at)}{" "}
					编辑
					{(item.active_share_count ?? 0) > 0 && ` · ${item.active_share_count} 条短链`}
				</span>
			</div>
		</article>
	);
}

/**
 * 个人简历工作区列表页（/resumes）。
 *
 * 按 UED 文档墙呈现：每份简历直接展示为 A4 纸面缩略图，不套外框卡片；
 * 多页简历带叠页纸边与页数角标，顶部提供配额条、新建与 Schema v1 JSON 校验导入。
 */
export function ResumeStudioPage() {
	const navigate = useNavigate();
	const { data: me, isLoading: meLoading } = useMe({ enabled: true });
	const canManageSelf = useHasPermission("resume:self");
	const listQuery = useMyResumes(Boolean(me && canManageSelf));
	const quotaQuery = useMyResumeQuota(Boolean(me && canManageSelf));
	const createMutation = useCreateMyResume();
	const cloneMutation = useCloneMyResume();
	const deleteMutation = useDeleteMyResume();
	const importMutation = useImportMyResumeJSON();

	const [importOpen, setImportOpen] = useState(false);
	const [importPreview, setImportPreview] = useState<ParsedImportPreview | null>(null);
	const [importError, setImportError] = useState("");
	const [deleteTarget, setDeleteTarget] = useState<ResumeSummaryDTO | null>(null);
	const fileInputRef = useRef<HTMLInputElement>(null);

	if (meLoading) {
		return (
			<PageShell className="max-w-6xl space-y-8 py-10">
				<Skeleton className="h-10 w-52" />
				<div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
					<Skeleton className="h-[337px] w-[238px]" />
					<Skeleton className="h-[337px] w-[238px]" />
				</div>
			</PageShell>
		);
	}

	if (!canManageSelf) {
		return (
			<PageShell className="max-w-3xl py-16">
				<Empty
					title="暂无个人简历管理权限"
					description="当前账号角色未开启 resume:self 权限，请联系站点管理员调整角色授权。"
				/>
			</PageShell>
		);
	}

	const resumes = listQuery.data ?? [];
	const maxPerUser = quotaQuery.data?.max_per_user ?? 10;
	const count = quotaQuery.data?.count ?? resumes.length;
	const isFull = count >= maxPerUser;
	const barSlots = Math.min(maxPerUser, 10);
	const filledSlots = Math.min(
		barSlots,
		Math.round((count / Math.max(1, maxPerUser)) * barSlots),
	);

	const handleCreateBlank = async () => {
		if (isFull) {
			toast.error(`已达到 ${maxPerUser} 份简历上限`);
			return;
		}
		try {
			const created = await createMutation.mutateAsync({
				title: "未命名简历",
				locale: "zh-CN",
				template_id: "airy-grid",
			});
			toast.success("已创建空白简历（已从个人资料预填姓名）");
			void navigate({ to: "/resumes/$id", params: { id: created.id } });
		} catch (err) {
			toast.error(resumeErrorMessage(err, "创建简历失败"));
		}
	};

	const handleClone = async (item: ResumeSummaryDTO) => {
		try {
			const cloned = await cloneMutation.mutateAsync({ id: item.id });
			toast.success(`已复制「${item.title}」为新草稿`);
			void navigate({ to: "/resumes/$id", params: { id: cloned.id } });
		} catch (err) {
			toast.error(resumeErrorMessage(err, "复制简历失败"));
		}
	};

	const handleExportJSON = async (item: ResumeSummaryDTO) => {
		try {
			const data = await exportMyResumeJSON(item.id, "draft");
			const safeName = item.title.replace(/[\\/:*?"<>|]/g, "-");
			triggerJSONDownload(`${safeName || "resume"}.json`, data);
			toast.success("已导出 Schema v1 JSON 备份");
		} catch (err) {
			toast.error(resumeErrorMessage(err, "导出 JSON 失败"));
		}
	};

	const handleConfirmDelete = async () => {
		if (!deleteTarget) return;
		try {
			await deleteMutation.mutateAsync({
				id: deleteTarget.id,
				expectedVersion: deleteTarget.version,
			});
			toast.success(`已删除「${deleteTarget.title}」`);
			setDeleteTarget(null);
		} catch (err) {
			toast.error(resumeErrorMessage(err, "删除简历失败"));
		}
	};

	const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		e.target.value = "";
		if (!file) return;
		setImportError("");
		try {
			const text = await file.text();
			const parsed = JSON.parse(text) as ResumeExportJSONDTO;
			if (!parsed || typeof parsed !== "object" || !parsed.document) {
				setImportError("文件缺少 document 字段，请上传 Violet 导出的 Schema v1 JSON");
				setImportPreview(null);
				return;
			}
			const sections = parsed.document.sections ?? [];
			const itemCount = sections.reduce((sum, s) => sum + (s.items?.length ?? 0), 0);
			setImportPreview({
				filename: file.name,
				sizeLabel: `${(file.size / 1024).toFixed(1)} KB`,
				payload: parsed,
				sectionCount: sections.length,
				itemCount,
				templateName: getResumeTemplateName(parsed.template_id),
			});
		} catch {
			setImportError("无法解析 JSON 文件，请检查文件格式");
			setImportPreview(null);
		}
	};

	const handleConfirmImport = async () => {
		if (!importPreview) return;
		try {
			const created = await importMutation.mutateAsync(importPreview.payload);
			toast.success(`已导入为新简历「${created.title}」`);
			setImportOpen(false);
			setImportPreview(null);
			void navigate({ to: "/resumes/$id", params: { id: created.id } });
		} catch (err) {
			toast.error(resumeErrorMessage(err, "导入 JSON 失败"));
		}
	};

	const displayName = me?.display_name || me?.username || "你的名字";

	return (
		<PageShell className="max-w-280 py-10">
			<input
				ref={fileInputRef}
				type="file"
				accept="application/json,.json"
				className="hidden"
				onChange={handleFileChange}
			/>

			{/* 顶部标题、配额条与操作 */}
			<header className="flex flex-wrap items-end gap-4">
				<h1 className="font-semibold text-3xl tracking-tight sm:text-4xl">我的简历</h1>

				<div className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
					<span className="inline-flex gap-0.5" aria-hidden="true">
						{Array.from({ length: barSlots }, (_, i) => (
							<span
								key={`q-${i}`}
								className={`h-1 w-3.5 rounded-sm ${i < filledSlots ? "bg-foreground" : "bg-border"}`}
							/>
						))}
					</span>
					<span className="font-mono">
						<strong className="font-medium text-foreground">{count}</strong> /{" "}
						{maxPerUser} 份
					</span>
				</div>

				<div className="flex items-center gap-2">
					<Button
						variant="secondary"
						size="sm"
						onClick={() => {
							setImportPreview(null);
							setImportError("");
							setImportOpen(true);
						}}
					>
						<Upload className="size-4" />
						导入 JSON
					</Button>

					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button size="sm" disabled={isFull || createMutation.isPending}>
								<Plus className="size-4" />
								{isFull ? `已达 ${maxPerUser} 份上限` : "新建简历"}
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end" className="w-64">
							<DropdownMenuItem onClick={handleCreateBlank}>
								<FilePlus2 className="mr-2.5 size-4 shrink-0" />
								<div className="flex flex-col">
									<span className="font-medium text-sm">空白简历</span>
									<span className="text-xs text-muted-foreground">
										姓名和头像取自个人资料
									</span>
								</div>
							</DropdownMenuItem>
							{resumes[0] && (
								<DropdownMenuItem onClick={() => handleClone(resumes[0])}>
									<Copy className="mr-2.5 size-4 shrink-0" />
									<div className="flex flex-col">
										<span className="font-medium text-sm">
											复制一份现有简历
										</span>
										<span className="text-xs text-muted-foreground">
											换个岗位方向改写时用
										</span>
									</div>
								</DropdownMenuItem>
							)}
							<DropdownMenuItem
								onClick={() => {
									setImportPreview(null);
									setImportError("");
									setImportOpen(true);
								}}
							>
								<Upload className="mr-2.5 size-4 shrink-0" />
								<div className="flex flex-col">
									<span className="font-medium text-sm">从 JSON 导入</span>
									<span className="text-xs text-muted-foreground">
										Violet 导出的 Schema v1 备份
									</span>
								</div>
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				</div>
			</header>

			{/* 列表主体 / 空状态 */}
			{listQuery.isLoading ? (
				<div className="mt-10 grid grid-cols-[repeat(auto-fill,minmax(238px,1fr))] gap-x-8 gap-y-12">
					<Skeleton className="h-[337px] w-[238px]" />
					<Skeleton className="h-[337px] w-[238px]" />
				</div>
			) : listQuery.isError ? (
				<div className="mt-10">
					<Empty
						title="加载简历列表失败"
						description={resumeErrorMessage(listQuery.error, "请稍后重试。")}
						action={
							<Button variant="secondary" onClick={() => void listQuery.refetch()}>
								重试
							</Button>
						}
					/>
				</div>
			) : resumes.length === 0 ? (
				<section className="mt-12 grid items-center gap-12 rounded-2xl bg-card p-8 shadow-sm ring-1 ring-border/60 md:grid-cols-[minmax(0,1fr)_300px] md:p-14">
					<div>
						<h2 className="font-semibold text-2xl leading-snug sm:text-3xl">
							写第一份简历
						</h2>
						<p className="mt-3 max-w-md text-sm leading-7 text-muted-foreground">
							经历、项目、技能像写文档一样填写，右侧实时排成多页
							A4。发布后可以公开在主页，也可以在后续通过私密链接定向投递。
						</p>
						<div className="mt-7 flex flex-wrap gap-2.5">
							<Button disabled={createMutation.isPending} onClick={handleCreateBlank}>
								从空白开始
							</Button>
							<Button
								variant="secondary"
								onClick={() => {
									setImportPreview(null);
									setImportError("");
									setImportOpen(true);
								}}
							>
								导入 JSON
							</Button>
						</div>
					</div>

					<div
						aria-hidden="true"
						className="rp-sheet-surface relative hidden h-106 w-75 rounded-[3px] p-9 md:block"
					>
						{me?.avatar_url && (
							<img
								src={me.avatar_url}
								alt=""
								className="absolute top-9 right-8 size-12 rounded-full object-cover"
							/>
						)}
						<p className="font-bold font-serif text-2xl tracking-wide">{displayName}</p>
						<p className="mt-1.5 text-xs italic opacity-55">
							一句话介绍自己
							<span className="ml-0.5 inline-block h-3.5 w-[1.5px] animate-pulse bg-current align-middle" />
						</p>
						<div className="mt-4 h-px bg-current opacity-85" />
					</div>
				</section>
			) : (
				<section className="mt-10 grid grid-cols-[repeat(auto-fill,minmax(238px,1fr))] gap-x-8 gap-y-12">
					{resumes.map((item) => (
						<ResumePaperCard
							key={item.id}
							item={item}
							onClone={handleClone}
							onExportJSON={handleExportJSON}
							onRequestDelete={setDeleteTarget}
						/>
					))}

					<button
						type="button"
						disabled={isFull || createMutation.isPending}
						onClick={handleCreateBlank}
						className="flex h-[337px] w-[238px] flex-col items-center justify-center gap-3 rounded-[3px] border border-dashed border-border bg-card/50 text-sm text-muted-foreground transition-colors hover:border-foreground/30 hover:bg-card hover:text-foreground disabled:cursor-not-allowed disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
					>
						<span className="inline-flex size-11 items-center justify-center rounded-full bg-muted/80 text-foreground">
							<Plus className="size-5" />
						</span>
						<span>{isFull ? `已达 ${maxPerUser} 份上限` : "新建简历"}</span>
					</button>
				</section>
			)}

			{/* 导入 JSON 校验对话框 */}
			<Dialog open={importOpen} onOpenChange={setImportOpen}>
				<DialogContent size="md">
					<DialogHeader>
						<DialogTitle>导入 JSON</DialogTitle>
						<DialogDescription>
							导入后生成一份新的草稿，不会覆盖现有简历。
						</DialogDescription>
					</DialogHeader>

					<DialogBody>
						{!importPreview ? (
							<button
								type="button"
								onClick={() => fileInputRef.current?.click()}
								className="flex h-36 w-full flex-col items-center justify-center gap-2 rounded-xl bg-muted/70 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
							>
								<Upload className="size-5" />
								<span>点击选择 .json 文件</span>
							</button>
						) : (
							<div className="space-y-3">
								<div className="flex items-center gap-3 rounded-xl bg-muted/70 px-3.5 py-3">
									<span className="inline-flex size-9 items-center justify-center rounded-lg bg-card font-mono text-[11px] font-medium text-muted-foreground">
										JSON
									</span>
									<div className="min-w-0 flex-1">
										<p className="truncate font-semibold text-sm">
											{importPreview.filename}
										</p>
										<p className="font-mono text-xs text-muted-foreground">
											{importPreview.sizeLabel}
										</p>
									</div>
									<Button
										size="sm"
										variant="secondary"
										onClick={() => fileInputRef.current?.click()}
									>
										换一个
									</Button>
								</div>

								<ul className="space-y-1.5 text-xs">
									<li className="flex items-center gap-2">
										<Check className="size-4 text-success" />
										<span>
											Schema v{importPreview.payload.schema_version || 1}
											，结构校验通过
										</span>
									</li>
									<li className="flex items-center gap-2">
										<Check className="size-4 text-success" />
										<span>
											{importPreview.sectionCount} 个区块、
											{importPreview.itemCount} 个条目，模板「
											{importPreview.templateName}」
										</span>
									</li>
								</ul>
							</div>
						)}

						{importError && (
							<p className="mt-2.5 text-xs text-destructive">{importError}</p>
						)}
					</DialogBody>

					<DialogFooter>
						<Button variant="secondary" onClick={() => setImportOpen(false)}>
							取消
						</Button>
						<Button
							disabled={!importPreview || importMutation.isPending}
							onClick={handleConfirmImport}
						>
							{importMutation.isPending ? "导入中..." : "导入为新简历"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<ConfirmDialog
				open={Boolean(deleteTarget)}
				onOpenChange={(open) => {
					if (!open) setDeleteTarget(null);
				}}
				title={`删除「${deleteTarget?.title ?? ""}」？`}
				description="删除后该简历的工作稿与历史发布快照都将移除，且无法恢复。"
				confirmLabel="删除简历"
				destructive
				loading={deleteMutation.isPending}
				onConfirm={handleConfirmDelete}
			/>
		</PageShell>
	);
}
