import { iconProps } from "@violet/ui";
import { Eye, FileText, Flag, MessageSquare } from "lucide-react";
import type { CSSProperties } from "react";
import { formatOverviewDelta, formatOverviewNumber, sumOverviewDays } from "../lib/metrics";
import type { OverviewData, OverviewDay } from "../model/overview";
import { OverviewNumber } from "./OverviewNumber";

const SEGMENTS = Array.from({ length: 20 }, (_, i) => i);

function Segments({ ratio, label }: { ratio: number; label: string }) {
	const filled = Math.round(Math.max(0, Math.min(1, ratio)) * SEGMENTS.length);
	return (
		<div className="overview-segments" role="img" aria-label={label} title={label}>
			{SEGMENTS.map((i) => (
				<i
					key={i}
					data-filled={i < filled || undefined}
					style={{ "--i": i } as CSSProperties}
				/>
			))}
		</div>
	);
}

/** 相比基期的真实涨跌；没有基数时保持中性，不给出无意义的百分比。 */
export function OverviewDelta({ value, previous }: { value: number; previous: number }) {
	const direction =
		previous > 0 && value !== previous ? (value > previous ? "up" : "down") : undefined;
	return (
		<span className="overview-badge" data-direction={direction}>
			{formatOverviewDelta(value, previous)}
		</span>
	);
}

function CommentsMetric({ days, pending }: { days: OverviewDay[]; pending?: number }) {
	const current = sumOverviewDays(days.slice(-7), "comments");
	const previous = sumOverviewDays(days.slice(-14, -7), "comments");
	if (current === undefined || previous === undefined) return null;
	// 同一窗口长度才可比：用最近 30 个结束日的滚动七天峰值作分段条上限。
	let sum = 0;
	let peak = 0;
	const first = Math.max(0, days.length - 36);
	for (let i = first; i < days.length; i++) {
		sum += days[i].comments ?? 0;
		if (i >= first + 7) sum -= days[i - 7].comments ?? 0;
		if (i >= first + 6) peak = Math.max(peak, sum);
	}
	return (
		<article className="overview-card">
			<h2 className="overview-card-heading">
				<MessageSquare {...iconProps(16)} />7 日评论
			</h2>
			<div className="overview-reading">
				<b>
					<OverviewNumber value={current} />
				</b>
				<OverviewDelta value={current} previous={previous} />
			</div>
			<div className="overview-card-meta">
				<span>前 7 日 {formatOverviewNumber(previous)}</span>
				<span>
					{pending === undefined
						? "待审数不可用"
						: `待审 ${formatOverviewNumber(pending)}`}
				</span>
			</div>
			<Segments
				ratio={peak > 0 ? current / peak : 0}
				label={`近 30 天的滚动七日评论峰值 ${peak} 条`}
			/>
		</article>
	);
}

function GoalMetric({ total, target, week }: { total: number; target: number; week: number }) {
	const percent = Math.min(100, (total / target) * 100);
	const remaining = Math.max(0, target - total);
	return (
		<article className="overview-card overview-goal">
			<h2 className="overview-card-heading">
				<Flag {...iconProps(16)} />
				累计浏览
				<span className="overview-trailing">
					<strong>
						<OverviewNumber value={total} />
					</strong>{" "}
					/ {formatOverviewNumber(target)}
				</span>
			</h2>
			<div
				className="overview-goal-track"
				style={{ "--progress": `${percent}%` } as CSSProperties}
			>
				<progress
					className="sr-only"
					aria-label="浏览里程碑"
					value={Math.min(total, target)}
					max={target}
				/>
				<div className="overview-goal-fill" />
				<b className="overview-goal-value">{Math.round(percent)}% 达成</b>
				<span className="overview-goal-mark">今天</span>
			</div>
			<div className="overview-card-meta">
				<span>
					{remaining ? `还差 ${formatOverviewNumber(remaining)}` : "已达成里程碑"}
					{remaining > 0 &&
						week > 0 &&
						` · 按近 7 日均速约 ${formatOverviewNumber(Math.ceil((remaining * 7) / week))} 天`}
				</span>
				<span>里程碑 {formatOverviewNumber(target)}</span>
			</div>
		</article>
	);
}

/** 站点日界来自统计接口。评论、文章与未配置的目标不会以示例值填满首行。 */
export function OverviewMetrics({ data, pending }: { data: OverviewData; pending?: number }) {
	const today = data.days.at(-1)?.views;
	const yesterday = data.days.at(-2)?.views;
	if (today === undefined || yesterday === undefined) return null;
	const peak = Math.max(...data.days.slice(-30).map((day) => day.views));
	const ratio = peak > 0 ? today / peak : 0;
	const posts = data.posts;
	return (
		<section
			aria-label="关键指标"
			className="overview-metrics"
			data-goal={Boolean(data.view_goal) || undefined}
		>
			<article className="overview-card">
				<h2 className="overview-card-heading">
					<Eye {...iconProps(16)} />
					今日浏览
				</h2>
				<div className="overview-reading">
					<b>
						<OverviewNumber value={today} />
					</b>
					<OverviewDelta value={today} previous={yesterday} />
				</div>
				<div className="overview-card-meta">
					<span>昨日 {formatOverviewNumber(yesterday)}</span>
					<span>
						30 日峰值 {formatOverviewNumber(peak)} · {Math.round(ratio * 100)}%
					</span>
				</div>
				<Segments
					ratio={ratio}
					label={`今日浏览占 30 日峰值的 ${Math.round(ratio * 100)}%`}
				/>
			</article>
			<CommentsMetric days={data.days} pending={pending} />
			{posts && (
				<article className="overview-card">
					<h2 className="overview-card-heading">
						<FileText {...iconProps(16)} />
						文章
					</h2>
					<div className="overview-reading">
						<b>
							<OverviewNumber value={posts.total} />
						</b>
						<span className="overview-badge">
							{formatOverviewNumber(posts.draft)} 篇草稿
						</span>
					</div>
					<div className="overview-card-meta">
						<span>已发布 {formatOverviewNumber(posts.published)}</span>
						<span>本月新增 {formatOverviewNumber(posts.month_new)}</span>
					</div>
					<Segments
						ratio={posts.total ? posts.published / posts.total : 0}
						label={`${posts.total} 篇文章中，已发布 ${posts.published} 篇、已排期 ${posts.scheduled} 篇`}
					/>
				</article>
			)}
			{data.view_goal !== undefined && data.view_goal > 0 && (
				<GoalMetric
					total={data.total_views}
					target={data.view_goal}
					week={sumOverviewDays(data.days.slice(-7), "views") ?? 0}
				/>
			)}
		</section>
	);
}
