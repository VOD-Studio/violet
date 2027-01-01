import { useProjects } from "@entities/project/api/queries";
import type { Project } from "@entities/project/model/types";
import { formatRecentDate } from "@shared/lib/date";
import { Link } from "@tanstack/react-router";
import { AboutList, MoreArrow } from "./AboutList";

const SHOWN = 5;

/** 还在往前做的项目，按项目列表的顺序。 */
export function CurrentProjects() {
	const { data, isPending } = useProjects();
	const projects = (data ?? []).filter((project) => project.status === "active").slice(0, SHOWN);
	return (
		<AboutList
			id="growing"
			title="正在做"
			loading={isPending}
			note={emptyNote(isPending, projects.length, !!data)}
			more={
				<Link to="/projects">
					全部项目
					<MoreArrow />
				</Link>
			}
		>
			{projects.map((project) => (
				<li key={project.id}>
					<Link to="/projects/$slug" params={{ slug: project.slug }} preload={false}>
						<b>{project.title}</b>
						<small suppressHydrationWarning>{detail(project)}</small>
						{project.description && <span>{project.description}</span>}
					</Link>
				</li>
			))}
		</AboutList>
	);
}

/** 发过版的写最近一版，没发过的写用什么做的。 */
function detail({ release, tech_stack }: Project) {
	if (!release) return (tech_stack ?? []).slice(0, 3).join("，");
	const date = formatRecentDate(release.published_at);
	return date ? `${release.tag}，${date}` : release.tag;
}

function emptyNote(pending: boolean, count: number, loaded: boolean) {
	if (pending) return "正在取…";
	if (count > 0) return undefined;
	return loaded ? "手上暂时没有。" : "这会儿取不到，去项目里看。";
}
