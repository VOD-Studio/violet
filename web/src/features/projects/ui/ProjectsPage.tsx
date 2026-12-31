import { useJournalFeed } from "@entities/note/api/queries";
import type { JournalProgressHealth } from "@entities/note/model/journal";
import { JournalProgressCard } from "@entities/note/ui/JournalProgressCard";
import { useProjects } from "@entities/project/api/queries";
import { PROJECT_STATUS_LABELS, type Project } from "@entities/project/model/types";
import { formatDate } from "@shared/lib/date";
import { Button, Empty, PageShell, Segmented, Skeleton, TooltipProvider } from "@violet/ui";
import { ProjectCard } from "./ProjectCard";

/** 项目总览的筛选口径；稳定迭代与进行中的项目同组，progress 展示仓库日常进展。 */
export type ProjectFilter = "all" | "active" | "archived" | "progress";

/** 项目总览数据及由路由控制的筛选。 */
export interface ProjectsPageProps {
	/** 路由 loader 的首屏数据。 */
	initialData?: Project[];
	filter: ProjectFilter;
	onFilterChange: (filter: ProjectFilter) => void;
}

const GRID_CLASS = "grid grid-cols-1 gap-6 md:grid-cols-2 lg:gap-8";
const SHELL_CLASS = "max-w-292 lg:pt-16.5";
const HEADING_CLASS = "font-serif text-4xl leading-[1.15] font-semibold md:text-[3.25rem]";

/** 路由尚未取得列表时的骨架；请求失败后可在当前地址重试。 */
export function ProjectsPageFallback({ onRetry }: { onRetry?: () => void }) {
	return (
		<PageShell className={SHELL_CLASS}>
			<h1 className={`mb-6 md:mb-10 ${HEADING_CLASS}`}>项目</h1>
			{onRetry ? <ProjectListError onRetry={onRetry} /> : <ProjectListSkeleton />}
		</PageShell>
	);
}

function ProjectListError({ onRetry }: { onRetry: () => void }) {
	return (
		<Empty
			title="项目暂时加载失败"
			description="请稍后重试。"
			action={<Button onClick={onRetry}>重试</Button>}
			className="py-20"
		/>
	);
}

function ProjectListSkeleton() {
	return (
		<div role="status" aria-label="正在加载项目" className={GRID_CLASS}>
			<Skeleton className="aspect-4/3" />
			<Skeleton className="aspect-4/3" />
		</div>
	);
}

/** 项目总览保留后端展示顺序，筛选只使用已加载的列表；仓库进展视图承接全站公开项目的提交与版本流。 */
export function ProjectsPage({ initialData, filter, onFilterChange }: ProjectsPageProps) {
	const { data: projects, isError, refetch } = useProjects({}, initialData);
	let visible = projects;
	if (filter !== "all" && filter !== "progress") {
		visible = projects?.filter(({ status }) => {
			if (filter === "archived") return status === "archived";
			return status === "active" || status === "stable";
		});
	}
	return (
		<PageShell className={SHELL_CLASS}>
			<div className="mb-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-4 md:mb-10">
				<h1 className={HEADING_CLASS}>项目</h1>
				<Segmented<ProjectFilter>
					aria-label="筛选项目状态"
					value={filter}
					onValueChange={onFilterChange}
					segments={[
						{
							value: "all",
							label: "全部",
							trailing: projects && (
								<span className="font-mono tabular-nums">{projects.length}</span>
							),
						},
						{ value: "active", label: PROJECT_STATUS_LABELS.active },
						{ value: "archived", label: PROJECT_STATUS_LABELS.archived },
						{ value: "progress", label: "仓库进展" },
					]}
				/>
			</div>
			{filter === "progress" ? (
				<ProjectProgressFeed />
			) : visible === undefined ? (
				isError ? (
					<ProjectListError onRetry={() => void refetch()} />
				) : (
					<ProjectListSkeleton />
				)
			) : visible.length === 0 ? (
				<Empty
					title="暂无项目"
					description={projects?.length ? "没有符合当前筛选的项目" : "还没有发布任何项目"}
					className="py-20"
				/>
			) : (
				<TooltipProvider>
					<ul aria-label="项目列表" className={GRID_CLASS}>
						{visible.map((project) => (
							<ProjectCard key={project.id} project={project} />
						))}
					</ul>
				</TooltipProvider>
			)}
		</PageShell>
	);
}

function progressHealthText(health: JournalProgressHealth | null): string | null {
	if (!health || health.state === "ready") return null;
	if (health.state === "unconfigured") return "还没有公开项目绑定仓库。";
	if (health.state === "syncing") return "仓库进展正在首次同步，稍后会补全。";
	return "仓库进展暂时没有同步到最新，最近几天可能不全。";
}

function ProjectProgressFeed() {
	const feed = useJournalFeed({ type: "progress", limit: 24 });
	const days = feed.entries.filter((entry) => entry.kind === "progress");
	const healthText = progressHealthText(feed.progress);

	if (feed.isLoading) {
		return (
			<div aria-busy="true" className="space-y-4">
				<Skeleton className="h-28 rounded-xl" />
				<Skeleton className="h-36 rounded-xl" />
			</div>
		);
	}
	if (feed.isError) {
		return (
			<Empty
				title="仓库进展加载失败"
				description="暂时无法读取公开项目的提交与发布记录，请重试。"
				action={<Button onClick={() => void feed.refetch()}>重试</Button>}
				className="py-20"
			/>
		);
	}
	if (days.length === 0 && !feed.hasMore) {
		return (
			<Empty
				title="暂无仓库进展"
				description={healthText ?? "公开项目的提交和发布会按天汇总在这里。"}
				className="py-20"
			/>
		);
	}

	return (
		<div className="space-y-5">
			{healthText && (
				<p role="status" className="text-sm text-muted-foreground">
					{healthText}
				</p>
			)}
			<div className="space-y-4">
				{days.map(({ progress }) => (
					<div
						key={`${progress.day}:${progress.project.id}`}
						className="grid grid-cols-1 gap-2 md:grid-cols-[6.5rem_minmax(0,1fr)] md:gap-4"
					>
						<time
							dateTime={progress.day}
							className="font-mono text-xs text-muted-foreground tabular-nums md:pt-4"
						>
							{formatDate(progress.day, "dotted-date")}
						</time>
						<JournalProgressCard progress={progress} />
					</div>
				))}
			</div>
			{feed.hasMore && (
				<div className="pt-4 text-center">
					{feed.loadMoreFailed && (
						<p role="status" className="mb-2 text-sm text-muted-foreground">
							下一页加载失败，已保留当前进展。
						</p>
					)}
					<Button variant="outline" loading={feed.loadingMore} onClick={feed.loadMore}>
						{feed.loadMoreFailed ? "重试加载更多" : "加载更多进展"}
					</Button>
				</div>
			)}
		</div>
	);
}
