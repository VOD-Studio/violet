import { useJournalFeed } from "@entities/note/api/queries";
import type { JournalProgressHealth } from "@entities/note/model/journal";
import { Link } from "@tanstack/react-router";
import { Badge, Button, Spinner } from "@violet/ui";
import { GitCommitHorizontal } from "lucide-react";

/** 同步未就绪时说明这份汇总可能不全。 */
function healthText(health: JournalProgressHealth | null): string | null {
	if (!health || health.state === "ready") return null;
	if (health.state === "unconfigured") return "还没有公开项目绑定仓库，所以没有仓库进展。";
	if (health.state === "syncing") return "仓库进展正在首次同步，稍后会补全。";
	return "仓库进展暂时没有同步到最新，最近几天可能不全。";
}

/**
 * 仓库进展的只读视图：来自公开项目默认分支的提交与发布，按项目和日期自动汇总。
 * 它不是手写类型，不计入手写记录，也不能在这里编辑。
 */
export function NoteProgressList() {
	const feed = useJournalFeed({ type: "progress" });
	const health = healthText(feed.progress);
	const days = feed.entries.flatMap((entry) =>
		entry.kind === "progress" ? [entry.progress] : [],
	);

	return (
		<section aria-label="仓库进展" className="flex min-h-0 flex-1 flex-col gap-3">
			<p className="text-xs text-muted-foreground">
				来源：公开项目仓库默认分支的提交与发布，按项目和日期自动汇总。只读，不算进手写记录，也不代表当天的提交属于哪条手记。
			</p>
			{health && (
				<p role="status" className="text-sm text-muted-foreground">
					{health}
				</p>
			)}
			{feed.isLoading ? (
				<div className="flex justify-center py-10">
					<Spinner aria-label="正在加载仓库进展" />
				</div>
			) : feed.isError ? (
				<div className="flex flex-col items-center gap-2 py-10 text-sm text-muted-foreground">
					<p>仓库进展加载失败</p>
					<Button size="sm" variant="outline" onClick={() => void feed.refetch()}>
						重试
					</Button>
				</div>
			) : days.length === 0 ? (
				<p className="py-10 text-center text-sm text-muted-foreground">还没有仓库进展</p>
			) : (
				<ul className="divide-y divide-edge-hairline rounded-xl border border-edge-hairline">
					{days.map((day) => (
						<li
							key={`${day.project.id}:${day.day}`}
							className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:gap-4"
						>
							<div className="flex shrink-0 items-center gap-2 sm:w-44">
								<Badge
									tone="accent"
									icon={<GitCommitHorizontal aria-hidden="true" />}
								>
									进展
								</Badge>
								<span className="truncate text-sm font-medium">
									{day.project.title}
								</span>
							</div>
							<p className="min-w-0 flex-1 text-sm wrap-anywhere text-muted-foreground">
								{day.summary || "当天有仓库活动"}
							</p>
							<p className="shrink-0 text-xs text-muted-foreground tabular-nums">
								{[
									day.commit_count > 0 && `${day.commit_count} 个提交`,
									day.release_count > 0 && `${day.release_count} 次发布`,
								]
									.filter(Boolean)
									.join(" · ")}
								<span className="ms-3">{day.day}</span>
							</p>
						</li>
					))}
				</ul>
			)}
			{feed.hasMore && (
				<div className="flex justify-center">
					<Button
						size="sm"
						variant="outline"
						disabled={feed.loadingMore}
						onClick={feed.loadMore}
					>
						{feed.loadMoreFailed ? "重试加载更多" : "加载更多"}
					</Button>
				</div>
			)}
			<p className="text-xs text-muted-foreground">
				<Link
					to="/projects"
					search={{ status: "progress" }}
					className="underline-offset-4 hover:underline"
				>
					在项目页查看完整仓库进展
				</Link>
			</p>
		</section>
	);
}
