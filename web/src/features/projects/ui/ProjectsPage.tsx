import { useProjects } from "@entities/project/api/queries";
import { PROJECT_STATUS_LABELS, type Project } from "@entities/project/model/types";
import { LakeHead, LakeNotice, LakePage, LakeRetry, Shimmer } from "@shared/ui/lake-page";
import { TooltipProvider, WaterSegments } from "@violet/ui";
import { ProgressFeed } from "./ProgressFeed";
import { ProjectRow } from "./ProjectRow";
import styles from "./Projects.module.css";

/** 项目总览的筛选口径；稳定迭代与进行中的项目同组，progress 展示仓库日常进展。 */
export type ProjectFilter = "all" | "active" | "archived" | "progress";

/** 项目总览数据及由路由控制的筛选。 */
export interface ProjectsPageProps {
	/** 路由 loader 的首屏数据。 */
	initialData?: Project[];
	filter: ProjectFilter;
	onFilterChange: (filter: ProjectFilter) => void;
}

/** 路由尚未取得列表时的占位；请求失败后可在当前地址重试。 */
export function ProjectsPageFallback({ onRetry }: { onRetry?: () => void }) {
	return (
		<LakePage>
			<LakeHead title="项目" detail="在做的东西" />
			{onRetry ? <ListError onRetry={onRetry} /> : <ListLoading />}
		</LakePage>
	);
}

function ListError({ onRetry }: { onRetry: () => void }) {
	return <LakeRetry title="项目没加载出来" onRetry={onRetry} />;
}

function ListLoading() {
	return (
		<div role="status" aria-busy="true" aria-label="正在加载项目" className={styles.loading}>
			{[118, 150, 118].map((height, index) => (
				<Shimmer key={index} className="rounded-[34px]" style={{ height }} />
			))}
		</div>
	);
}

/** 项目总览：保留后端展示顺序，筛选只使用已加载的列表；仓库进展是全站公开项目的提交与版本。 */
export function ProjectsPage({ initialData, filter, onFilterChange }: ProjectsPageProps) {
	const { data: projects, isError, refetch } = useProjects({}, initialData);
	const visible = projects?.filter(
		({ status }) => filter === "all" || (status === "archived") === (filter === "archived"),
	);
	return (
		<LakePage>
			<LakeHead title="项目" detail="在做的东西">
				<WaterSegments<ProjectFilter>
					label="筛选项目状态"
					track
					value={filter}
					onValueChange={onFilterChange}
					segments={[
						{ value: "all", label: projects ? `全部 ${projects.length}` : "全部" },
						{ value: "active", label: PROJECT_STATUS_LABELS.active },
						{ value: "archived", label: PROJECT_STATUS_LABELS.archived },
						{ value: "progress", label: "仓库进展" },
					]}
				/>
			</LakeHead>
			{filter === "progress" ? (
				<ProgressFeed />
			) : visible === undefined ? (
				isError ? (
					<ListError onRetry={() => void refetch()} />
				) : (
					<ListLoading />
				)
			) : visible.length === 0 ? (
				filter === "archived" ? (
					<LakeNotice title="没有归档的项目" description="停下来的项目会收在这里。" />
				) : (
					<LakeNotice title="还没有项目" />
				)
			) : (
				<TooltipProvider>
					<ul aria-label="项目列表" className={styles.rows}>
						{visible.map((project, index) => (
							<ProjectRow key={project.id} project={project} first={index === 0} />
						))}
					</ul>
				</TooltipProvider>
			)}
		</LakePage>
	);
}
