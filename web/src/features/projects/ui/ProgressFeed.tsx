import { journalDayQueryOptions, useJournalFeed } from "@entities/note/api/queries";
import type { JournalProgressDay, JournalProgressHealth } from "@entities/note/model/journal";
import { formatTime, SITE_TIME_ZONE } from "@shared/lib/date";
import { LakeNotice, LakeRetry, Shimmer } from "@shared/ui/lake-page";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { WaterButton } from "@violet/ui";
import { useState } from "react";
import { commitTide } from "../lib/commit-tide";
import { splitCommitTitle } from "../lib/commit-title";
import styles from "./Projects.module.css";

const WEEKDAYS = "日一二三四五六";

function healthText(health: JournalProgressHealth | null): string | null {
	if (!health || health.state === "ready") return null;
	if (health.state === "unconfigured") return "还没有公开项目绑定仓库。";
	if (health.state === "syncing") return "正在第一次同步，前面的日子过一会儿补上。";
	return "暂时没有同步到最新，最近几天可能不全。";
}

/** 仓库进展：公开项目每天的提交和版本，一天一段。 */
export function ProgressFeed() {
	const feed = useJournalFeed({ type: "progress", limit: 24 });
	const entries = feed.entries.flatMap((entry) =>
		entry.kind === "progress" ? [entry.progress] : [],
	);
	const note = healthText(feed.progress);

	if (feed.isLoading) {
		return (
			<div role="status" aria-busy="true" aria-label="正在加载仓库进展">
				{[200, 260].map((height) => (
					<div key={height} className={styles.day}>
						<Shimmer className="size-16 rounded-[20px]" />
						<Shimmer className="rounded-[34px]" style={{ height }} />
					</div>
				))}
			</div>
		);
	}
	if (feed.isError) {
		return <LakeRetry title="仓库进展没加载出来" onRetry={() => void feed.refetch()} />;
	}
	if (entries.length === 0 && !feed.hasMore) {
		return (
			<LakeNotice
				title="还没有进展"
				description={note ?? "公开项目的提交和版本会按天收在这里。"}
			/>
		);
	}

	const days = new Map<string, JournalProgressDay[]>();
	for (const progress of entries) {
		const projects = days.get(progress.day);
		if (projects) projects.push(progress);
		else days.set(progress.day, [progress]);
	}
	const busiest = Math.max(0, ...entries.map((progress) => progress.commit_count));
	return (
		<>
			{note && (
				<p role="status" className={styles.note}>
					{note}
				</p>
			)}
			{[...days].map(([day, projects]) => (
				<section key={day} className={styles.day}>
					<DayHeading day={day} />
					<div className={styles.cards}>
						{projects.map((progress) => (
							<ProgressCard
								key={progress.project.id}
								progress={progress}
								busiest={busiest}
							/>
						))}
					</div>
				</section>
			))}
			{feed.hasMore && (
				<div className={styles.more}>
					{feed.loadMoreFailed && <p role="alert">更早的没加载出来，上面的都还在。</p>}
					<WaterButton variant="soft" loading={feed.loadingMore} onClick={feed.loadMore}>
						{feed.loadMoreFailed ? "再试一次" : "更早的进展"}
					</WaterButton>
				</div>
			)}
		</>
	);
}

function DayHeading({ day }: { day: string }) {
	const [year, month, date] = day.split("-").map(Number);
	const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, date)).getUTCDay()];
	return (
		<h2 className={styles.date}>
			<time dateTime={day} className="contents">
				<b>{date}</b>
				<span>{month} 月</span>
				<span>周{weekday}</span>
			</time>
		</h2>
	);
}

interface ProgressCardProps {
	progress: JournalProgressDay;
	/** 一起展示的日子里提交最多的一天有多少次。 */
	busiest: number;
}

function ProgressCard({ progress, busiest }: ProgressCardProps) {
	const [expanded, setExpanded] = useState(false);
	const full = useQuery({
		...journalDayQueryOptions(progress.project.id, progress.day),
		enabled: expanded,
	});
	// 展开过的日子还在缓存里，回到页面直接给全部，否则按钮已经没了，剩下的就看不到
	const commits = full.data?.commits ?? progress.commits;
	const hidden = full.data ? 0 : progress.commit_count - progress.commits.length;
	const { commit_count, release_count, feature_count, fix_count } = progress;
	const first = formatTime(progress.first_at, "minute", "", SITE_TIME_ZONE);
	const last = formatTime(progress.last_at, "minute", "", SITE_TIME_ZONE);
	const counts = [
		commit_count > 0 && `${commit_count} 次提交`,
		release_count > 0 && `发了 ${release_count} 版`,
	].filter(Boolean);
	const changes = [
		feature_count > 0 && `${feature_count} 处新增`,
		fix_count > 0 && `${fix_count} 处修复`,
	].filter(Boolean);

	return (
		<article className={styles.card}>
			<header>
				<Link to="/projects/$slug" params={{ slug: progress.project.slug }}>
					{progress.project.title}
				</Link>
				<span>{counts.join("，")}</span>
				<span className={styles.span}>
					{first === last ? first : `${first} 到 ${last}`}
				</span>
			</header>
			{commit_count > 0 && (
				<>
					<div aria-hidden="true" className={styles.water}>
						<svg
							aria-hidden="true"
							viewBox="0 0 1440 92"
							preserveAspectRatio="none"
						>
							<path d={commitTide(progress.commit_slots, busiest)} />
						</svg>
						{[6, 12, 18].map((hour) => (
							<span key={hour} style={{ left: `${(hour / 24) * 100}%` }}>
								{hour} 点
							</span>
						))}
					</div>
					<h3>{changes.join("，") || "只有收尾的小改动"}</h3>
					<ul aria-label="提交" className={styles.commits}>
						{commits.map((commit) => {
							const { kind, subject } = splitCommitTitle(commit.title);
							return (
								<li key={commit.sha}>
									<small>{kind}</small>
									<a href={commit.url} target="_blank" rel="noreferrer">
										{subject}
									</a>
								</li>
							);
						})}
					</ul>
				</>
			)}
			{(progress.releases.length > 0 || hidden > 0) && (
				<footer>
					{progress.releases.length > 0 && (
						<ul aria-label="版本" className={styles.tags}>
							{progress.releases.map((release) => (
								<li key={release.tag}>
									<a
										href={release.url}
										target="_blank"
										rel="noreferrer"
										title={release.title}
									>
										{release.tag}
									</a>
								</li>
							))}
						</ul>
					)}
					{hidden > 0 && (
						<WaterButton
							variant="ghost"
							size="sm"
							loading={full.isFetching}
							className={styles.rest}
							onClick={() => (full.isError ? void full.refetch() : setExpanded(true))}
						>
							{full.isError ? "没加载出来，再试一次" : `另外 ${hidden} 次提交`}
						</WaterButton>
					)}
				</footer>
			)}
		</article>
	);
}
