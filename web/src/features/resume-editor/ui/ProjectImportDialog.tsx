import type { Repo } from "@entities/github/model/types";
import { useProjects } from "@entities/project/api/queries";
import {
	createEmptyBullet,
	createLocalResumeId,
	parseGitHubRepoSlug,
	resumeErrorMessage,
} from "@entities/resume/model/helpers";
import type { ResumeSectionItem } from "@entities/resume/model/types";
import { apiGet } from "@shared/api/request";
import {
	Badge,
	Button,
	Checkbox,
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Input,
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@violet/ui";
import { FolderGit2, GitBranch, Search, Star } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

export interface ProjectImportDialogProps {
	open: boolean;
	capacity: number;
	fullMessage: string;
	onOpenChange: (open: boolean) => void;
	/** 选中站内项目或确认 GitHub 仓库快照后的批量回调 */
	onImportItems: (items: ResumeSectionItem[]) => boolean;
}

/**
 * 项目快照导入弹窗（对齐 UED `ResumeEditorImport`）：
 * 支持站内公开项目多选导入，以及 GitHub 仓库拉取预览后一键生成结构化项目条目。
 */
export function ProjectImportDialog({
	open,
	capacity,
	fullMessage,
	onOpenChange,
	onImportItems,
}: ProjectImportDialogProps) {
	const projectsQuery = useProjects({ limit: 100 });
	const [tab, setTab] = useState("site");
	const [search, setSearch] = useState("");
	const [selectedIds, setSelectedIds] = useState<string[]>([]);
	const [repoInput, setRepoInput] = useState("");
	const [fetchingRepo, setFetchingRepo] = useState(false);
	const [fetchedRepo, setFetchedRepo] = useState<{ slug: string; repo: Repo } | null>(null);

	const filteredProjects = useMemo(() => {
		const list = projectsQuery.data ?? [];
		const q = search.trim().toLowerCase();
		if (!q) return list;
		return list.filter(
			(p) =>
				p.title.toLowerCase().includes(q) ||
				(p.description ?? "").toLowerCase().includes(q) ||
				(p.tech_stack ?? []).some((t) => t.toLowerCase().includes(q)),
		);
	}, [projectsQuery.data, search]);

	const toggleProject = (id: string) => {
		setSelectedIds((prev) =>
			prev.includes(id)
				? prev.filter((x) => x !== id)
				: prev.length < capacity
					? [...prev, id]
					: prev,
		);
	};

	const handleFetchGitHub = async () => {
		if (capacity === 0) return;
		const slug = parseGitHubRepoSlug(repoInput);
		if (!slug) {
			toast.error("请输入有效的 GitHub 仓库链接或 owner/repo");
			return;
		}
		setFetchingRepo(true);
		try {
			const encodedPath = slug.split("/").map(encodeURIComponent).join("/");
			const repo = await apiGet<Repo>(`/github/repos/${encodedPath}`);
			setFetchedRepo({ slug, repo });
		} catch (err) {
			setFetchedRepo(null);
			toast.error(resumeErrorMessage(err, "拉取 GitHub 仓库信息失败，请确认仓库为公开仓库"));
		} finally {
			setFetchingRepo(false);
		}
	};

	const handleConfirmImport = () => {
		const nowISO = new Date().toISOString();
		if (tab === "site") {
			const all = projectsQuery.data ?? [];
			const picked = all.filter((p) => selectedIds.includes(p.id));
			if (picked.length === 0) return;
			const items: ResumeSectionItem[] = picked.map((proj) => ({
				id: createLocalResumeId("item"),
				visible: true,
				title: proj.title,
				subtitle: proj.status ? `站内项目 · ${proj.status}` : "站内项目",
				url: proj.url || proj.github_url || "",
				description_md: "",
				bullets: proj.description?.trim()
					? [createEmptyBullet("do", proj.description.trim())]
					: [createEmptyBullet("do")],
				links: [
					...(proj.github_url
						? [
								{
									id: createLocalResumeId("lk"),
									kind: "repo" as const,
									label: "仓库",
									url: proj.github_url,
								},
							]
						: []),
					...(proj.url
						? [
								{
									id: createLocalResumeId("lk"),
									kind: "live" as const,
									label: "线上",
									url: proj.url,
								},
							]
						: []),
				],
				tags: proj.tech_stack ?? [],
				source_project_id: proj.id,
				source_synced_at: nowISO,
			}));
			if (!onImportItems(items)) return;
			setSelectedIds([]);
			onOpenChange(false);
			toast.success(`已导入 ${items.length} 个站内项目快照`);
			return;
		}

		if (fetchedRepo) {
			const { slug, repo } = fetchedRepo;
			const repoUrl = repo.url || `https://github.com/${slug}`;
			const metrics =
				repo.stars > 0
					? `★ ${repo.stars}${repo.forks > 0 ? ` · Forks ${repo.forks}` : ""}`
					: "";
			const item: ResumeSectionItem = {
				id: createLocalResumeId("item"),
				visible: true,
				title: repo.name || slug,
				subtitle: "开源项目",
				metrics,
				url: repoUrl,
				description_md: "",
				bullets: repo.description?.trim()
					? [createEmptyBullet("do", repo.description.trim())]
					: [createEmptyBullet("do")],
				links: [
					{
						id: createLocalResumeId("lk"),
						kind: "repo",
						label: "仓库",
						url: repoUrl,
					},
				],
				tags: repo.language ? [repo.language] : [],
				source_repo: slug,
				source_synced_at: nowISO,
			};
			if (!onImportItems([item])) return;
			setRepoInput("");
			setFetchedRepo(null);
			onOpenChange(false);
			toast.success(`已导入 GitHub 仓库 ${slug}`);
		}
	};

	const canConfirm =
		tab === "site"
			? selectedIds.length > 0 && selectedIds.length <= capacity
			: capacity > 0 && Boolean(fetchedRepo);

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent size="lg">
				<DialogHeader>
					<DialogTitle>导入项目</DialogTitle>
					<DialogDescription>
						导入的是一份独立快照：之后在简历里修改不会影响原项目，原项目更新也不会覆盖你的改写。
					</DialogDescription>
				</DialogHeader>
				<DialogBody className="space-y-2">
					<p role="status" className="text-sm text-muted-foreground">
						{capacity === 0
							? fullMessage
							: tab === "site"
								? `还可选择 ${Math.max(0, capacity - selectedIds.length)} 个项目`
								: `此区块还可导入 ${capacity} 个项目`}
					</p>

					<Tabs value={tab} onValueChange={setTab}>
						<TabsList className="grid w-full grid-cols-2">
							<TabsTrigger value="site">
								<FolderGit2 className="mr-1.5 size-4" />
								站内项目
							</TabsTrigger>
							<TabsTrigger value="github">
								<GitBranch className="mr-1.5 size-4" />
								GitHub 仓库
							</TabsTrigger>
						</TabsList>

						<TabsContent value="site" className="mt-4 space-y-3">
							<Input
								leading={<Search className="size-4" />}
								clearable
								aria-label="筛选站内项目"
								placeholder="按项目名、简介或技术栈筛选..."
								value={search}
								onChange={(e) => setSearch(e.target.value)}
								onClear={() => setSearch("")}
							/>

							<div className="max-h-72 space-y-1.5 overflow-y-auto p-1">
								{projectsQuery.isLoading ? (
									<p className="py-8 text-center text-sm text-muted-foreground">
										加载站内项目中...
									</p>
								) : filteredProjects.length === 0 ? (
									<p className="py-8 text-center text-sm text-muted-foreground">
										暂无匹配的站内公开项目
									</p>
								) : (
									filteredProjects.map((proj) => {
										const checked = selectedIds.includes(proj.id);
										const boxId = `import-proj-${proj.id}`;
										return (
											<label
												key={proj.id}
												htmlFor={boxId}
												className="flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-muted/50"
											>
												<Checkbox
													id={boxId}
													checked={checked}
													disabled={
														!checked && selectedIds.length >= capacity
													}
													onCheckedChange={() => toggleProject(proj.id)}
												/>
												<div className="min-w-0 flex-1 space-y-1">
													<p className="font-medium text-sm">
														{proj.title}
													</p>
													{proj.description && (
														<p className="line-clamp-2 text-xs text-muted-foreground">
															{proj.description}
														</p>
													)}
													{(proj.tech_stack ?? []).length > 0 && (
														<div className="flex flex-wrap gap-1 pt-0.5">
															{(proj.tech_stack ?? [])
																.slice(0, 6)
																.map((tech) => (
																	<Badge
																		key={tech}
																		tone="neutral"
																		className="text-[11px]"
																	>
																		{tech}
																	</Badge>
																))}
														</div>
													)}
												</div>
											</label>
										);
									})
								)}
							</div>
						</TabsContent>

						<TabsContent value="github" className="mt-4 space-y-4">
							<div className="flex gap-2">
								<Input
									className="font-mono"
									placeholder="https://github.com/owner/repo 或 owner/repo"
									value={repoInput}
									onChange={(e) => setRepoInput(e.target.value)}
									onKeyDown={(e) => {
										if (e.key === "Enter") {
											e.preventDefault();
											void handleFetchGitHub();
										}
									}}
								/>
								<Button
									variant="secondary"
									disabled={fetchingRepo || capacity === 0}
									onClick={handleFetchGitHub}
								>
									{fetchingRepo ? "拉取中…" : "拉取"}
								</Button>
							</div>

							{fetchedRepo ? (
								<div className="space-y-3 rounded-xl bg-muted/60 p-4">
									<div className="flex items-center gap-2">
										<GitBranch className="size-4 text-muted-foreground" />
										<span className="font-mono font-semibold text-sm">
											{fetchedRepo.slug}
										</span>
									</div>
									{fetchedRepo.repo.description && (
										<p className="text-sm text-foreground">
											{fetchedRepo.repo.description}
										</p>
									)}
									<div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
										<span className="inline-flex items-center gap-1 font-mono">
											<Star className="size-3.5" />
											{fetchedRepo.repo.stars}
										</span>
										{fetchedRepo.repo.language && (
											<span>{fetchedRepo.repo.language}</span>
										)}
									</div>
									<dl className="grid grid-cols-[64px_minmax(0,1fr)] gap-x-2.5 gap-y-1.5 border-t border-border/70 pt-3 text-xs">
										<dt className="text-muted-foreground">导入为</dt>
										<dd className="font-medium">
											{fetchedRepo.repo.name || fetchedRepo.slug} · 开源项目
											{fetchedRepo.repo.stars > 0
												? ` · ★ ${fetchedRepo.repo.stars}`
												: ""}
										</dd>
										{fetchedRepo.repo.language && (
											<>
												<dt className="text-muted-foreground">标签</dt>
												<dd>{fetchedRepo.repo.language}</dd>
											</>
										)}
									</dl>
								</div>
							) : (
								<p className="text-xs text-muted-foreground">
									通过后端代理拉取公开仓库元数据，不会在浏览器暴露凭据。
								</p>
							)}
						</TabsContent>
					</Tabs>
				</DialogBody>

				<DialogFooter>
					<Button variant="secondary" onClick={() => onOpenChange(false)}>
						取消
					</Button>
					<Button disabled={!canConfirm} onClick={handleConfirmImport}>
						{tab === "site"
							? `导入${selectedIds.length > 0 ? ` ${selectedIds.length} 个项目` : ""}`
							: "导入到项目区块"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
