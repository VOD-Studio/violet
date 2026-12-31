import { journalDayQueryOptions } from "@entities/note/api/queries";
import type { JournalCommit, JournalProgressDay } from "@entities/note/model/journal";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Badge, Button, Card, Tag } from "@violet/ui";
import { GitCommitHorizontal } from "lucide-react";
import { useState } from "react";

const PROGRESS_CLOCK = new Intl.DateTimeFormat("zh-CN", {
	timeZone: "Asia/Shanghai",
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
});

function formatProgressClock(value: string): string {
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? "" : PROGRESS_CLOCK.format(date);
}

const CONVENTIONAL = /^([a-z]+)(?:\([^)]*\))?!?:\s*(.+)$/i;

function splitCommit(title: string): { kind: string; subject: string } {
	const match = CONVENTIONAL.exec(title.trim());
	return match
		? { kind: match[1].toLowerCase(), subject: match[2] }
		: { kind: "", subject: title.trim() };
}

/** 一个项目一天的仓库进展：摘要、前几条提交、当天版本，可展开当天全部提交。 */
export function JournalProgressCard({ progress }: { progress: JournalProgressDay }) {
	const [expanded, setExpanded] = useState(false);
	const full = useQuery({
		...journalDayQueryOptions(progress.project.id, progress.day),
		enabled: expanded,
	});
	// 展开过的日子回到页面时仍在缓存里，直接给全部提交，否则展开按钮已隐藏、剩余提交就看不到了。
	const commits = full.data ? full.data.commits : progress.commits;
	const hidden = progress.commit_count - progress.commits.length;
	const first = formatProgressClock(progress.first_at);
	const last = formatProgressClock(progress.last_at);
	const span = first && last && first !== last ? `${first} – ${last}` : first;
	const counts = [
		progress.commit_count > 0 && `${progress.commit_count} 个提交`,
		progress.release_count > 0 && `${progress.release_count} 次发布`,
	]
		.filter(Boolean)
		.join(" · ");

	return (
		<article>
			<Card className="gap-2.5 px-4 py-4.5 sm:px-5.5">
				<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
					<div className="flex min-w-0 flex-wrap items-center gap-2">
						<Badge tone="accent" icon={<GitCommitHorizontal aria-hidden="true" />}>
							进展
						</Badge>
						<Tag asChild size="sm" className="max-w-full">
							<Link to="/projects/$slug" params={{ slug: progress.project.slug }}>
								<span className="truncate">{progress.project.title}</span>
							</Link>
						</Tag>
					</div>
					<p className="font-mono text-xs text-muted-foreground tabular-nums">
						{span && <span className="me-3">{span}</span>}
						{counts}
					</p>
				</div>
				{progress.summary && (
					<h3 className="wrap-anywhere font-serif text-[1.0625rem] leading-snug font-medium">
						{progress.summary}
					</h3>
				)}
				{commits.length > 0 && (
					<ul aria-label="提交" className="mt-1">
						{commits.map((commit) => (
							<CommitRow commit={commit} key={commit.sha} />
						))}
					</ul>
				)}
				{(progress.releases.length > 0 || (hidden > 0 && !full.data)) && (
					<div className="mt-1 flex flex-wrap items-center gap-1.5 border-t pt-3">
						{progress.releases.length > 0 && (
							<ul aria-label="版本" className="flex flex-wrap gap-1.5">
								{progress.releases.map((release) => (
									<li key={release.tag}>
										<Tag asChild size="sm" className="font-mono">
											<a
												href={release.url}
												target="_blank"
												rel="noreferrer"
												title={release.title}
											>
												{release.tag}
											</a>
										</Tag>
									</li>
								))}
							</ul>
						)}
						{hidden > 0 && !full.data && (
							<Button
								className="ms-auto"
								size="sm"
								variant="ghost"
								loading={full.isFetching}
								onClick={() =>
									full.isError ? void full.refetch() : setExpanded(true)
								}
							>
								{full.isError ? "加载失败，重试" : `另 ${hidden} 个提交`}
							</Button>
						)}
					</div>
				)}
			</Card>
		</article>
	);
}

/** 一条提交：左列 feat/fix 等类型，右侧链接到提交页。 */
export function CommitRow({ commit }: { commit: JournalCommit }) {
	const { kind, subject } = splitCommit(commit.title);
	return (
		<li className="flex items-baseline gap-2.5 py-1 text-[0.84375rem] leading-relaxed">
			<span className="w-14 flex-none truncate font-mono text-xs text-muted-foreground">
				{kind}
			</span>
			<a
				href={commit.url}
				target="_blank"
				rel="noreferrer"
				className="min-w-0 wrap-anywhere underline-offset-4 hover:underline"
			>
				{subject}
			</a>
		</li>
	);
}
