import { useGitHubRepo } from "@entities/github/api/queries";
import {
	PROJECT_STATUS_LABELS,
	type Project,
	type ProjectStatus,
} from "@entities/project/model/types";
import { parseGitHubRepoSlug } from "@entities/resume/model/helpers";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import { Cover } from "@features/admin-media/ui/Cover";
import {
	useCreateProject,
	useDeleteProject,
	useUpdateProject,
} from "@features/admin-projects/api/mutations";
import type { CreateProject } from "@features/admin-projects/model/types";
import { usePagedQuery } from "@features/admin-shared/ui/data-table";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { type ProjectPageQuery, useProjectsPaged } from "@features/projects/api/queries";
import { formatDate } from "@shared/lib/date";
import { createFileRoute } from "@tanstack/react-router";
import {
	Badge,
	type BadgeProps,
	Button,
	ConfirmDialog,
	DataTable,
	type DataTableColumn,
	type DataTableSort,
	Field,
	Input,
	iconProps,
	Modal,
	NumberInput,
	Segmented,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Tag,
	Textarea,
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@violet/ui";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";

/** 创建/编辑表单初值 */
const EMPTY: CreateProject = {
	title: "",
	slug: "",
	description: "",
	url: "",
	github_url: "",
	image_url: "",
	docs_url: "",
	status: "active",
	tech_stack: [],
	sort_order: 0,
};

function projectFormValues(project: Project): CreateProject {
	return {
		title: project.title,
		slug: project.slug,
		description: project.description,
		url: project.url,
		github_url: project.github_url,
		image_url: project.image_url,
		docs_url: project.docs_url,
		status: project.status,
		tech_stack: project.tech_stack,
		sort_order: project.sort_order,
	};
}

type StatusFilter = "all" | ProjectStatus;

/** 后台文案：开发中对应 active，维护中对应 stable；前台仍用各自的说法 */
const ADMIN_STATUS: Record<
	ProjectStatus,
	{ label: string; tone: NonNullable<BadgeProps["tone"]> }
> = {
	active: { label: "开发中", tone: "ok" },
	stable: { label: "维护中", tone: "neutral" },
	archived: { label: "已归档", tone: "off" },
};

/** 只取总数：limit 1 不拉整页 */
function useStatusCount(status?: ProjectStatus) {
	const { data } = useProjectsPaged({ page: 1, limit: 1, ...(status ? { status } : {}) });
	return data?.pagination?.total;
}

/** 星标只来自对应 GitHub 仓库；未绑仓库留空，查不到与零颗星区分 */
function ProjectStars({ githubUrl }: { githubUrl: string }) {
	const slug = githubUrl ? parseGitHubRepoSlug(githubUrl) : null;
	if (!slug) return null;
	return <RepoStars slug={slug} />;
}

function RepoStars({ slug }: { slug: string }) {
	const repo = useGitHubRepo(slug);
	if (repo.isLoading) return <span className="text-xs text-muted-foreground">…</span>;
	if (repo.isError || !repo.data) {
		return (
			<span className="text-xs text-muted-foreground" title="GitHub 仓库暂时查不到">
				查不到
			</span>
		);
	}
	return <span className="font-mono text-sm tabular-nums">{repo.data.stars}</span>;
}

export function AdminProjectsPage() {
	const [filter, setFilter] = useState<StatusFilter>("all");
	const pageQuery = useMemo<ProjectPageQuery>(
		() => ({ include: "release", ...(filter === "all" ? {} : { status: filter }) }),
		[filter],
	);
	const {
		data: paged,
		isLoading,
		error,
		refetch,
		pagination,
		setPage,
	} = usePagedQuery(useProjectsPaged, pageQuery);
	const counts = {
		all: useStatusCount(),
		active: useStatusCount("active"),
		stable: useStatusCount("stable"),
		archived: useStatusCount("archived"),
	};
	const label = (text: string, count: number | undefined) =>
		count === undefined ? text : `${text} ${count}`;
	const projects = paged?.data ?? [];
	const [dialogOpen, setDialogOpen] = useState(false);
	const [editing, setEditing] = useState<Project | null>(null);
	const [deleteId, setDeleteId] = useState<string | null>(null);
	const [sort, setSort] = useState<DataTableSort | null>(null);

	const canCreate = useHasPermission("project:create");
	const canUpdate = useHasPermission("project:update");
	const canDelete = useHasPermission("project:delete");

	const sortedProjects = useMemo(() => {
		if (!sort) return projects;
		const copy = [...projects];
		copy.sort((a, b) => {
			const av = a[sort.key as keyof Project];
			const bv = b[sort.key as keyof Project];
			const cmp = String(av).localeCompare(String(bv), "zh");
			return sort.order === "asc" ? cmp : -cmp;
		});
		return copy;
	}, [projects, sort]);

	// TODO: 项目管理当前无批量操作后端接口；如需复选框批量删除，需后端支持。
	// TODO: 项目有 sort_order 字段，但缺少拖拽排序批量更新接口（如 POST /admin/projects/reorder）。

	const openCreate = () => {
		setEditing(null);
		setDialogOpen(true);
	};

	const openEdit = (p: Project) => {
		setEditing(p);
		setDialogOpen(true);
	};

	const columns: DataTableColumn<Project>[] = [
		{
			key: "title",
			header: "项目",
			hideable: false,
			sortable: true,
			cell: (row) => (
				<div className="flex min-w-0 items-center gap-3">
					{row.image_url ? (
						<img
							src={row.image_url}
							alt=""
							className="size-9 shrink-0 rounded-lg bg-muted object-cover"
						/>
					) : (
						<span
							aria-hidden
							className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-sm font-semibold text-muted-foreground"
						>
							{row.title.trim().charAt(0) || "?"}
						</span>
					)}
					<div className="min-w-0">
						<div className="truncate font-medium">{row.title}</div>
						{row.description ? (
							<div className="line-clamp-1 text-xs text-muted-foreground">
								{row.description}
							</div>
						) : null}
					</div>
				</div>
			),
		},
		{
			key: "status",
			header: "状态",
			width: "90px",
			cell: (row) => (
				<Badge tone={ADMIN_STATUS[row.status].tone}>{ADMIN_STATUS[row.status].label}</Badge>
			),
		},
		{
			key: "tech_stack",
			header: "技术栈",
			cell: (row) =>
				row.tech_stack?.length ? (
					<div className="flex flex-wrap gap-1">
						{row.tech_stack.map((t) => (
							<Tag key={t}>{t}</Tag>
						))}
					</div>
				) : null,
		},
		{
			key: "stars",
			header: "星标",
			width: "80px",
			cell: (row) => <ProjectStars githubUrl={row.github_url} />,
		},
		{
			key: "release",
			header: "最新版本",
			width: "120px",
			cell: (row) =>
				row.release ? (
					<a
						href={row.release.html_url}
						target="_blank"
						rel="noreferrer"
						className="block min-w-0 hover:text-primary"
					>
						<span className="block truncate font-mono text-sm">{row.release.tag}</span>
						<span className="block text-xs text-muted-foreground">
							{formatDate(row.release.published_at)}
						</span>
					</a>
				) : null,
		},
		{
			key: "roadmap",
			header: "路线图",
			width: "90px",
			cell: (row) =>
				row.roadmap && row.roadmap.progress.total > 0 ? (
					<span className="font-mono text-sm tabular-nums">
						{row.roadmap.progress.completed}/{row.roadmap.progress.total}
					</span>
				) : null,
		},
		{
			key: "_actions",
			header: "操作",
			width: "96px",
			sticky: "right",
			cell: (row) => (
				<div className="flex items-center gap-1">
					{canUpdate ? (
						<Tooltip>
							<TooltipTrigger asChild>
								<span>
									<Button
										iconOnly
										size="sm"
										variant="ghost"
										onClick={() => openEdit(row)}
										aria-label={`编辑项目 ${row.title}`}
									>
										<Pencil {...iconProps(14)} />
									</Button>
								</span>
							</TooltipTrigger>
							<TooltipContent>编辑</TooltipContent>
						</Tooltip>
					) : null}
					{canDelete ? (
						<Tooltip>
							<TooltipTrigger asChild>
								<span>
									<Button
										iconOnly
										size="sm"
										variant="ghost"
										className="text-destructive hover:bg-destructive/10 hover:text-destructive"
										onClick={() => setDeleteId(row.id)}
										aria-label={`删除项目 ${row.title}`}
									>
										<Trash2 {...iconProps(14)} />
									</Button>
								</span>
							</TooltipTrigger>
							<TooltipContent>删除</TooltipContent>
						</Tooltip>
					) : null}
				</div>
			),
		},
	];

	return (
		<TooltipProvider>
			<PageShell
				title="项目"
				description="维护状态由你设定，不按发版或路线图进度推断；已归档的项目仍可公开查看。"
				action={
					canCreate ? (
						<Button size="sm" onClick={openCreate}>
							<Plus {...iconProps(14)} /> 新建项目
						</Button>
					) : null
				}
				sticky={
					<div className="flex flex-wrap items-center gap-3 pt-1">
						<Segmented
							value={filter}
							onValueChange={(value) => {
								setFilter(value as StatusFilter);
								setPage(1);
							}}
							segments={[
								{ value: "all", label: label("全部", counts.all) },
								{ value: "active", label: label("开发中", counts.active) },
								{ value: "stable", label: label("维护中", counts.stable) },
								{ value: "archived", label: label("已归档", counts.archived) },
							]}
						/>
					</div>
				}
			>
				<DataTable<Project>
					data={sortedProjects}
					columns={columns}
					pagination={pagination}
					keyExtractor={(row) => row.id}
					selectable={false}
					loading={isLoading}
					error={error ? new Error(error.message) : null}
					onRetry={() => refetch()}
					sort={sort}
					onSortChange={setSort}
					storageKey="admin-projects-columns"
					caption="项目列表"
					emptyTitle="暂无项目"
					emptyDescription="还没有创建任何项目"
				/>

				<ProjectDialog open={dialogOpen} onOpenChange={setDialogOpen} editing={editing} />

				<DeleteProjectDialog
					deleteId={deleteId}
					onOpenChange={(open) => !open && setDeleteId(null)}
				/>
			</PageShell>
		</TooltipProvider>
	);
}

/** ProjectDialog - 创建/编辑项目弹窗（编辑时在顶层调用 useUpdateProject） */
function ProjectDialog({
	open,
	onOpenChange,
	editing,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	editing: Project | null;
}) {
	const createMut = useCreateProject();
	const updateMut = useUpdateProject(editing?.id ?? "");
	const isEditing = editing !== null;

	const {
		register,
		handleSubmit,
		control,
		reset,
		formState: { errors },
	} = useForm<CreateProject>({ values: editing ? projectFormValues(editing) : EMPTY });

	useEffect(() => {
		if (open) reset();
	}, [open, reset]);

	const onSubmit = (values: CreateProject) => {
		const onSuccess = () => onOpenChange(false);
		if (isEditing) {
			updateMut.mutate(values, { onSuccess });
		} else {
			createMut.mutate(values, { onSuccess });
		}
	};

	return (
		<Modal
			open={open}
			onOpenChange={onOpenChange}
			title={isEditing ? "编辑项目" : "创建项目"}
			size="md"
			footer={
				<Button
					type="submit"
					form="project-form"
					disabled={createMut.isPending || updateMut.isPending}
				>
					{isEditing ? "保存" : "创建"}
				</Button>
			}
		>
			<form id="project-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
				<div className="space-y-1.5">
					<label htmlFor="project-title" className="text-sm font-medium">
						标题 <span className="text-destructive">*</span>
					</label>
					<Input id="project-title" {...register("title", { required: true })} />
				</div>
				<Field
					label="网址标识"
					hint={
						isEditing
							? "仅限小写字母、数字和单连字符；修改后原网址将失效。"
							: "仅限小写字母、数字和单连字符；留空按标题生成。"
					}
					error={errors.slug?.message}
				>
					<Input
						id="project-slug"
						placeholder="violet"
						maxLength={255}
						required={isEditing}
						pattern="[a-z0-9]+(-[a-z0-9]+)*"
						{...register("slug", {
							required: isEditing ? "请输入网址标识" : false,
							pattern: {
								value: /^[a-z0-9]+(-[a-z0-9]+)*$/,
								message: "仅限小写字母、数字和单连字符",
							},
						})}
					/>
				</Field>
				<div className="space-y-1.5">
					<label htmlFor="project-desc" className="text-sm font-medium">
						描述
					</label>
					<Textarea id="project-desc" rows={3} {...register("description")} />
				</div>
				<div className="grid grid-cols-2 gap-4">
					<div className="space-y-1.5">
						<label htmlFor="project-url" className="text-sm font-medium">
							演示 URL
						</label>
						<Input id="project-url" {...register("url")} />
					</div>
					<div className="space-y-1.5">
						<label htmlFor="project-github" className="text-sm font-medium">
							GitHub URL
						</label>
						<Input id="project-github" {...register("github_url")} />
					</div>
				</div>
				<div className="grid gap-4 sm:grid-cols-2">
					<div className="space-y-1.5">
						<label htmlFor="project-status" className="text-sm font-medium">
							项目状态
						</label>
						<Controller
							name="status"
							control={control}
							render={({ field }) => (
								<Select
									value={field.value ?? "active"}
									onValueChange={field.onChange}
								>
									<SelectTrigger id="project-status" className="w-full">
										<SelectValue>
											{ADMIN_STATUS[field.value ?? "active"].label}
										</SelectValue>
									</SelectTrigger>
									<SelectContent>
										{(
											Object.keys(PROJECT_STATUS_LABELS) as ProjectStatus[]
										).map((value) => (
											<SelectItem key={value} value={value}>
												{ADMIN_STATUS[value].label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							)}
						/>
					</div>
					<Field label="文档地址" hint="填写已可访问的站内路径或完整网址，留空不显示。">
						<Input id="project-docs-url" {...register("docs_url")} />
					</Field>
				</div>
				<div className="space-y-1.5">
					<label htmlFor="project-cover" className="text-sm font-medium">
						封面图
					</label>
					<Controller
						name="image_url"
						control={control}
						render={({ field }) => (
							<Cover
								id="project-cover"
								value={field.value}
								onChange={field.onChange}
								onClear={() => field.onChange("")}
								title="选择项目封面图"
							/>
						)}
					/>
				</div>
				<div className="grid grid-cols-2 gap-4">
					<div className="space-y-1.5">
						<label htmlFor="project-stack" className="text-sm font-medium">
							技术栈（逗号分隔）
						</label>
						<Controller
							name="tech_stack"
							control={control}
							defaultValue={[]}
							render={({ field }) => (
								<Input
									id="project-stack"
									value={
										Array.isArray(field.value)
											? field.value.join(", ")
											: (field.value ?? "")
									}
									onChange={(event) => {
										const tags = event.target.value.split(",");
										const normalized = tags.map((tag) => tag.trim());
										field.onChange(normalized.filter(Boolean));
									}}
									placeholder="React, Go, PostgreSQL"
								/>
							)}
						/>
					</div>
					<div className="space-y-1.5">
						<label htmlFor="project-sort" className="text-sm font-medium">
							排序
						</label>
						<NumberInput
							id="project-sort"
							{...register("sort_order", { valueAsNumber: true })}
						/>
					</div>
				</div>
			</form>
		</Modal>
	);
}

/** DeleteProjectDialog - 删除确认（顶层调用 useDeleteProject） */
function DeleteProjectDialog({
	deleteId,
	onOpenChange,
}: {
	deleteId: string | null;
	onOpenChange: (open: boolean) => void;
}) {
	const deleteMut = useDeleteProject(deleteId ?? "");
	return (
		<ConfirmDialog
			open={!!deleteId}
			onOpenChange={onOpenChange}
			onConfirm={() => {
				if (deleteId) deleteMut.mutate();
				onOpenChange(false);
			}}
			title="确认删除项目"
			description="确定要删除这个项目吗？"
			confirmLabel="删除"
			loading={deleteMut.isPending}
		/>
	);
}

export const Route = createFileRoute("/admin/projects")({
	component: AdminProjectsPage,
});
