import type { Repo } from "@entities/github/model/types";
import { useProjects } from "@entities/project/api/queries";
import {
	createLocalResumeId,
	parseGitHubRepoSlug,
	resumeErrorMessage,
} from "@entities/resume/model/helpers";
import type { ResumeSectionItem } from "@entities/resume/model/types";
import { apiGet } from "@shared/api/request";
import {
	Badge,
	Button,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	Input,
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@violet/ui";
import { FolderGit2, GitBranch, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

export interface ProjectImportDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** 选中站内项目或拉取 GitHub 仓库成功后的快照回调 */
	onImport: (item: ResumeSectionItem) => void;
}

/**
 * 项目快照导入弹窗：支持从站内公开项目导入或通过 GitHub 仓库 URL 一键拉取简介与语言。
 *
 * 导入结果为简历条目独立快照，后续编辑不会反向影响站内项目。
 */
export function ProjectImportDialog({ open, onOpenChange, onImport }: ProjectImportDialogProps) {
	const projectsQuery = useProjects({ limit: 100 });
	const [search, setSearch] = useState("");
	const [repoInput, setRepoInput] = useState("");
	const [fetchingRepo, setFetchingRepo] = useState(false);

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

	const handleImportGitHub = async () => {
		const slug = parseGitHubRepoSlug(repoInput);
		if (!slug) {
			toast.error("请输入有效的 GitHub 仓库链接或 owner/repo");
			return;
		}
		setFetchingRepo(true);
		try {
			const encodedPath = slug.split("/").map(encodeURIComponent).join("/");
			const repo = await apiGet<Repo>(`/github/repos/${encodedPath}`);
			const tags = repo.language ? [repo.language] : [];
			const statsLine =
				repo.stars > 0 ? `\n\n- GitHub Stars: ${repo.stars} · Forks: ${repo.forks}` : "";
			onImport({
				id: createLocalResumeId("item"),
				visible: true,
				title: repo.name || slug,
				subtitle: "开源项目",
				url: repo.url || `https://github.com/${slug}`,
				description_md: `${repo.description || ""}${statsLine}`.trim(),
				tags,
				source_repo: slug,
				source_synced_at: new Date().toISOString(),
			});
			setRepoInput("");
			onOpenChange(false);
			toast.success(`已导入 GitHub 仓库 ${slug}`);
		} catch (err) {
			toast.error(resumeErrorMessage(err, "拉取 GitHub 仓库信息失败，请确认仓库为公开仓库"));
		} finally {
			setFetchingRepo(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent size="lg">
				<DialogHeader>
					<DialogTitle>导入项目快照</DialogTitle>
					<DialogDescription>
						从站内公开项目或公开 GitHub 仓库一键拉取信息，生成可独立编辑的简历条目快照。
					</DialogDescription>
				</DialogHeader>

				<Tabs defaultValue="site" className="mt-2">
					<TabsList className="grid w-full grid-cols-2">
						<TabsTrigger value="site">
							<FolderGit2 className="mr-1.5 size-4" />
							站内公开项目
						</TabsTrigger>
						<TabsTrigger value="github">
							<GitBranch className="mr-1.5 size-4" />
							GitHub 仓库 URL
						</TabsTrigger>
					</TabsList>

					<TabsContent value="site" className="mt-4 space-y-3">
						<div className="relative">
							<Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
							<Input
								className="pl-9"
								placeholder="按项目名、简介或技术栈筛选..."
								value={search}
								onChange={(e) => setSearch(e.target.value)}
							/>
						</div>

						<div className="max-h-72 space-y-2 overflow-y-auto p-1">
							{projectsQuery.isLoading ? (
								<p className="py-8 text-center text-sm text-muted-foreground">
									加载站内项目中...
								</p>
							) : filteredProjects.length === 0 ? (
								<p className="py-8 text-center text-sm text-muted-foreground">
									暂无匹配的站内公开项目
								</p>
							) : (
								filteredProjects.map((proj) => (
									<div
										key={proj.id}
										className="flex items-start justify-between gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/40"
									>
										<div className="min-w-0 space-y-1">
											<p className="font-medium text-sm">{proj.title}</p>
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
										<Button
											size="sm"
											variant="secondary"
											onClick={() => {
												onImport({
													id: createLocalResumeId("item"),
													visible: true,
													title: proj.title,
													subtitle: proj.status
														? `状态：${proj.status}`
														: "",
													url: proj.url || proj.github_url || "",
													description_md: proj.description || "",
													tags: proj.tech_stack ?? [],
													source_project_id: proj.id,
													source_synced_at: new Date().toISOString(),
												});
												onOpenChange(false);
												toast.success(`已导入站内项目「${proj.title}」`);
											}}
										>
											导入
										</Button>
									</div>
								))
							)}
						</div>
					</TabsContent>

					<TabsContent value="github" className="mt-4 space-y-4">
						<div className="space-y-2">
							<label htmlFor="github-repo-url" className="text-sm font-medium">
								仓库地址或 owner/repo
							</label>
							<div className="flex gap-2">
								<Input
									id="github-repo-url"
									placeholder="例如：https://github.com/VOD-Studio/violet 或 VOD-Studio/violet"
									value={repoInput}
									onChange={(e) => setRepoInput(e.target.value)}
									onKeyDown={(e) => {
										if (e.key === "Enter") {
											e.preventDefault();
											void handleImportGitHub();
										}
									}}
								/>
								<Button disabled={fetchingRepo} onClick={handleImportGitHub}>
									{fetchingRepo ? "拉取中..." : "拉取并导入"}
								</Button>
							</div>
							<p className="text-xs text-muted-foreground">
								通过后端代理拉取公开仓库元数据，不会在浏览器暴露 GitHub 凭据。
							</p>
						</div>
					</TabsContent>
				</Tabs>
			</DialogContent>
		</Dialog>
	);
}
