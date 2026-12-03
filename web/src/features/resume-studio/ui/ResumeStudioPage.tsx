import { exportMyResumeJSON } from "@entities/resume/api/client";
import {
	useCloneMyResume,
	useCreateMyResume,
	useDeleteMyResume,
	useImportMyResumeJSON,
	useMyResumes,
} from "@entities/resume/api/queries";
import { resumeErrorMessage } from "@entities/resume/model/helpers";
import type { ResumeExportJSONDTO, ResumeSummaryDTO } from "@entities/resume/model/types";
import { useMe } from "@features/auth/api/queries";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { Link, useNavigate } from "@tanstack/react-router";
import {
	Badge,
	Button,
	Card,
	ConfirmDialog,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Empty,
	Input,
	PageHeader,
	PageShell,
	Skeleton,
} from "@violet/ui";
import {
	Copy,
	Download,
	ExternalLink,
	FilePlus2,
	FileText,
	Globe,
	Pencil,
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

/**
 * 个人简历工作区列表页（/resumes）。
 *
 * 校验登录态与 `resume:self` 权限（所有注册用户默认自带，可被管理员按角色收回）。
 */
export function ResumeStudioPage() {
	const navigate = useNavigate();
	const { data: me, isLoading: meLoading } = useMe({ enabled: true });
	const canManageSelf = useHasPermission("resume:self");
	const listQuery = useMyResumes(Boolean(me && canManageSelf));
	const createMutation = useCreateMyResume();
	const cloneMutation = useCloneMyResume();
	const deleteMutation = useDeleteMyResume();
	const importMutation = useImportMyResumeJSON();

	const [createOpen, setCreateOpen] = useState(false);
	const [newTitle, setNewTitle] = useState("");
	const [newLocale, setNewLocale] = useState("zh-CN");
	const [deleteTarget, setDeleteTarget] = useState<ResumeSummaryDTO | null>(null);
	const fileInputRef = useRef<HTMLInputElement>(null);

	if (meLoading) {
		return (
			<PageShell className="max-w-5xl space-y-6">
				<Skeleton className="h-10 w-60" />
				<div className="grid gap-4 md:grid-cols-2">
					<Skeleton className="h-44 w-full" />
					<Skeleton className="h-44 w-full" />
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

	const handleCreate = async () => {
		try {
			const created = await createMutation.mutateAsync({
				title: newTitle.trim() || "未命名简历",
				locale: newLocale,
				template_id: "classic-mono",
			});
			setCreateOpen(false);
			setNewTitle("");
			toast.success("已创建新简历草稿");
			void navigate({ to: "/resumes/$id", params: { id: created.id } });
		} catch (err) {
			toast.error(resumeErrorMessage(err, "创建简历失败"));
		}
	};

	const handleClone = async (item: ResumeSummaryDTO) => {
		try {
			const cloned = await cloneMutation.mutateAsync({ id: item.id });
			toast.success(`已复制为「${cloned.title}」`);
		} catch (err) {
			toast.error(resumeErrorMessage(err, "复制简历失败"));
		}
	};

	const handleExportJSON = async (item: ResumeSummaryDTO) => {
		try {
			const exported = await exportMyResumeJSON(item.id, "draft");
			const safeName = (item.title || "resume").replace(/[\\/:*?"<>|]/g, "_");
			triggerJSONDownload(`${safeName}.resume.json`, exported);
			toast.success("已导出 Schema v1 JSON");
		} catch (err) {
			toast.error(resumeErrorMessage(err, "导出失败"));
		}
	};

	const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		e.target.value = "";
		if (!file) return;
		try {
			const text = await file.text();
			const parsed = JSON.parse(text) as ResumeExportJSONDTO;
			const created = await importMutation.mutateAsync(parsed);
			toast.success(`已导入「${created.title}」`);
			void navigate({ to: "/resumes/$id", params: { id: created.id } });
		} catch (err) {
			toast.error(resumeErrorMessage(err, "导入 JSON 失败，请确认文件符合 Schema v1 格式"));
		}
	};

	const handleConfirmDelete = async () => {
		if (!deleteTarget) return;
		try {
			await deleteMutation.mutateAsync({
				id: deleteTarget.id,
				expectedVersion: deleteTarget.version,
			});
			toast.success("简历已删除");
			setDeleteTarget(null);
		} catch (err) {
			toast.error(resumeErrorMessage(err, "删除简历失败"));
		}
	};

	const resumes = listQuery.data ?? [];
	const primaryResume = resumes.find((r) => r.is_primary_public);

	return (
		<PageShell className="max-w-5xl space-y-6">
			<PageHeader
				title="我的简历"
				description="维护面向不同岗位与语言的多份工作稿，选定一份发布为公开主简历。"
				actions={
					<div className="flex flex-wrap items-center gap-2">
						{me && primaryResume && (
							<Button variant="secondary" size="sm" asChild>
								<Link
									to="/users/$username/resume"
									params={{ username: me.username }}
								>
									<Globe className="size-4" />
									查看公开主简历
								</Link>
							</Button>
						)}
						<input
							ref={fileInputRef}
							type="file"
							accept="application/json,.json"
							className="hidden"
							onChange={handleImportFile}
						/>
						<Button
							variant="secondary"
							size="sm"
							disabled={importMutation.isPending}
							onClick={() => fileInputRef.current?.click()}
						>
							<Upload className="size-4" />
							导入 JSON
						</Button>
						<Button size="sm" onClick={() => setCreateOpen(true)}>
							<FilePlus2 className="size-4" />
							新建简历
						</Button>
					</div>
				}
			/>

			{listQuery.isLoading ? (
				<div className="grid gap-4 md:grid-cols-2">
					<Skeleton className="h-44 w-full" />
					<Skeleton className="h-44 w-full" />
				</div>
			) : listQuery.isError ? (
				<Empty
					title="加载简历列表失败"
					description={resumeErrorMessage(listQuery.error, "请刷新页面后重试")}
				/>
			) : resumes.length === 0 ? (
				<Card className="p-10">
					<Empty
						title="还没有创建简历"
						description="新建一份结构化简历，支持站内项目/GitHub 仓库一键导入、A4 实时预览与公开脱敏发布。"
						action={
							<Button onClick={() => setCreateOpen(true)}>
								<FilePlus2 className="size-4" />
								新建第一份简历
							</Button>
						}
					/>
				</Card>
			) : (
				<div className="grid gap-4 md:grid-cols-2">
					{resumes.map((item) => (
						<Card
							key={item.id}
							className="flex flex-col justify-between gap-4 p-5 transition-colors hover:border-foreground/20"
						>
							<div className="space-y-2.5">
								<div className="flex items-start justify-between gap-3">
									<div className="min-w-0">
										<Link
											to="/resumes/$id"
											params={{ id: item.id }}
											className="inline-flex items-center gap-2 font-semibold text-base hover:underline"
										>
											<FileText className="size-4 shrink-0 text-muted-foreground" />
											<span className="truncate">{item.title}</span>
										</Link>
										<p className="mt-1 font-mono text-xs text-muted-foreground">
											{item.locale} · {item.template_id} · v{item.version}
										</p>
									</div>
									<div className="flex shrink-0 flex-wrap justify-end gap-1.5">
										{item.is_primary_public && (
											<Badge tone="accent">公开主简历</Badge>
										)}
										{item.is_published ? (
											<Badge tone="ok">已发布</Badge>
										) : (
											<Badge tone="neutral">草稿</Badge>
										)}
										{item.is_published && item.has_unpublished_changes && (
											<Badge tone="warning">有未发布修改</Badge>
										)}
									</div>
								</div>

								<p className="text-xs text-muted-foreground">
									最近更新：{new Date(item.updated_at).toLocaleString("zh-CN")}
									{item.published_at
										? ` · 最近发布：${new Date(item.published_at).toLocaleString("zh-CN")}`
										: ""}
								</p>
							</div>

							<div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
								<div className="flex items-center gap-1.5">
									<Button size="sm" asChild>
										<Link to="/resumes/$id" params={{ id: item.id }}>
											<Pencil className="size-3.5" />
											编辑
										</Link>
									</Button>
									{item.is_primary_public && me && (
										<Button variant="ghost" size="sm" asChild>
											<Link
												to="/users/$username/resume"
												params={{ username: me.username }}
											>
												<ExternalLink className="size-3.5" />
												公开页
											</Link>
										</Button>
									)}
								</div>

								<div className="flex items-center gap-1">
									<Button
										variant="ghost"
										size="sm"
										aria-label={`复制 ${item.title}`}
										disabled={cloneMutation.isPending}
										onClick={() => handleClone(item)}
									>
										<Copy className="size-3.5" />
									</Button>
									<Button
										variant="ghost"
										size="sm"
										aria-label={`导出 JSON ${item.title}`}
										onClick={() => handleExportJSON(item)}
									>
										<Download className="size-3.5" />
									</Button>
									<Button
										variant="ghost"
										size="sm"
										aria-label={`删除 ${item.title}`}
										disabled={item.is_primary_public}
										title={
											item.is_primary_public
												? "公开主简历请先取消公开再删除"
												: "删除简历"
										}
										onClick={() => setDeleteTarget(item)}
									>
										<Trash2 className="size-3.5" />
									</Button>
								</div>
							</div>
						</Card>
					))}
				</div>
			)}

			<Dialog open={createOpen} onOpenChange={setCreateOpen}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>新建简历</DialogTitle>
						<DialogDescription>
							创建后会生成带默认标准区块的工作稿，不会自动公开。
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-4 py-2">
						<div className="space-y-1.5">
							<label htmlFor="new-resume-title" className="text-sm font-medium">
								简历标题（仅本人工作区可见）
							</label>
							<Input
								id="new-resume-title"
								placeholder="例如：2026 中文全栈工程师"
								value={newTitle}
								onChange={(e) => setNewTitle(e.target.value)}
							/>
						</div>
						<div className="space-y-1.5">
							<label htmlFor="new-resume-locale" className="text-sm font-medium">
								语言版本
							</label>
							<select
								id="new-resume-locale"
								value={newLocale}
								onChange={(e) => setNewLocale(e.target.value)}
								className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							>
								<option value="zh-CN">简体中文 (zh-CN)</option>
								<option value="en-US">English (en-US)</option>
							</select>
						</div>
					</div>
					<DialogFooter>
						<Button variant="secondary" onClick={() => setCreateOpen(false)}>
							取消
						</Button>
						<Button disabled={createMutation.isPending} onClick={handleCreate}>
							{createMutation.isPending ? "创建中..." : "创建并进入编辑"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<ConfirmDialog
				open={Boolean(deleteTarget)}
				onOpenChange={(open) => {
					if (!open) setDeleteTarget(null);
				}}
				title="确认删除简历？"
				description={
					deleteTarget
						? `将删除「${deleteTarget.title}」及其草稿与发布状态，删除后无法恢复。`
						: ""
				}
				confirmLabel="删除简历"
				destructive
				loading={deleteMutation.isPending}
				onConfirm={handleConfirmDelete}
			/>
		</PageShell>
	);
}
