import type { Project, ProjectReleaseSummary } from "@entities/project/model/types";
import { formatRecentDate } from "@shared/lib/date";
import { WaterNeck } from "@shared/ui/water-neck";
import { Link } from "@tanstack/react-router";
import { iconProps, Tooltip, TooltipContent, TooltipTrigger, WaterButton } from "@violet/ui";
import { ArrowUpRight, BookOpen, GitBranch, type LucideIcon } from "lucide-react";
import { projectLinks, releaseHref } from "../lib/project-links";
import { ProjectStatusPill } from "./ProjectStatusPill";
import styles from "./Projects.module.css";

/** 一行项目：整行都通向详情，版本和几个入口各有自己的链接。 */
export function ProjectRow({ project, first }: { project: Project; first: boolean }) {
	const { release } = project;
	const techStack = project.tech_stack ?? [];
	const { source, docs, visit } = projectLinks(project);
	return (
		<li className={styles.row}>
			{!first && <WaterNeck radius={34} gap={5} className={styles.neck} />}
			<div className={styles.name}>
				<h2>
					<Link to="/projects/$slug" params={{ slug: project.slug }} preload={false}>
						{project.title}
					</Link>
				</h2>
				<ProjectStatusPill status={project.status} />
			</div>
			<div className={styles.about}>
				{project.description && <p>{project.description}</p>}
				{techStack.length > 0 && (
					<ul aria-label="技术栈" className={styles.stack}>
						{techStack.map((tech) => (
							<li key={tech}>{tech}</li>
						))}
					</ul>
				)}
			</div>
			<div className={styles.release}>{release && <Release release={release} />}</div>
			<div className={styles.links}>
				{source && <Shortcut href={source} label="源码" icon={GitBranch} />}
				{docs && <Shortcut href={docs} label="文档" icon={BookOpen} />}
				{visit && <Shortcut href={visit} label="打开看看" icon={ArrowUpRight} />}
			</div>
		</li>
	);
}

function Release({ release }: { release: ProjectReleaseSummary }) {
	const href = releaseHref(release);
	const date = formatRecentDate(release.published_at);
	return (
		<>
			{href ? (
				<a href={href} target="_blank" rel="noopener noreferrer">
					{release.tag}
				</a>
			) : (
				<b>{release.tag}</b>
			)}
			<p>
				{date && (
					<>
						<time dateTime={release.published_at} suppressHydrationWarning>
							{date}
						</time>
						，
					</>
				)}
				<span>一共 {release.count} 版</span>
			</p>
		</>
	);
}

interface ShortcutProps {
	href: string;
	label: string;
	icon: LucideIcon;
}

function Shortcut({ href, label, icon: Icon }: ShortcutProps) {
	const external = !href.startsWith("/");
	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<WaterButton asChild iconOnly variant="ghost">
					<a
						href={href}
						aria-label={label}
						target={external ? "_blank" : undefined}
						rel={external ? "noopener noreferrer" : undefined}
					>
						<Icon {...iconProps(20)} aria-hidden="true" />
					</a>
				</WaterButton>
			</TooltipTrigger>
			<TooltipContent>{label}</TooltipContent>
		</Tooltip>
	);
}
