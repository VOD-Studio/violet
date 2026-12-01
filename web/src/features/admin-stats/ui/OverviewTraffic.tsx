import { iconProps, Segmented, type SegmentedItem } from "@violet/ui";
import { ChartColumn } from "lucide-react";
import { useMemo, useState } from "react";
import { formatOverviewDelta, formatOverviewNumber, sumOverviewDays } from "../lib/metrics";
import type { OverviewData, OverviewDay } from "../model/overview";
import { OverviewArticleDistribution } from "./OverviewArticleDistribution";
import { OverviewBubbleTimeline } from "./OverviewBubbleTimeline";
import { OverviewNumber } from "./OverviewNumber";
import "./overview-traffic.css";

type Period = "7" | "30";
const ranges: SegmentedItem<Period>[] = [
	{ value: "7", label: "7 天" },
	{ value: "30", label: "30 天" },
];

function totals(days: OverviewDay[]) {
	let views = 0;
	let published = 0;
	for (const day of days) {
		views += day.views;
		published += day.published;
	}
	return { views, comments: sumOverviewDays(days, "comments"), published };
}

interface TrendStatProps {
	label: string;
	value?: number;
	change: string;
	direction: number;
}

function TrendStat({ label, value, change, direction }: TrendStatProps) {
	return (
		<div>
			<dt>{label}</dt>
			<dd>
				{value === undefined ? (
					<small>未授权</small>
				) : (
					<>
						<strong>
							<OverviewNumber value={value} />
						</strong>
						<small data-direction={Math.sign(direction)} title="与上一等长周期相比">
							{change}
						</small>
					</>
				)}
			</dd>
		</div>
	);
}

function TrafficTrend({ data }: { data: OverviewData }) {
	const [period, setPeriod] = useState<Period>("30");
	const count = Number(period);
	const { days, current, previous } = useMemo(() => {
		const days = data.days.slice(-count);
		return {
			days,
			current: totals(days),
			previous: totals(data.days.slice(-count * 2, -count)),
		};
	}, [data.days, count]);
	const viewChange = formatOverviewDelta(current.views, previous.views);
	const viewDirection = previous.views ? current.views - previous.views : 0;
	const currentComments = current.comments;
	const previousComments = previous.comments;
	const canCompareComments = currentComments !== undefined && previousComments !== undefined;
	const newPublications = current.published - previous.published;
	return (
		<article className="overview-card overview-trend" aria-label="浏览趋势">
			<header className="overview-card-heading">
				<ChartColumn {...iconProps(16)} aria-hidden="true" />
				<h2>浏览趋势</h2>
				<Segmented
					aria-label="时间范围"
					className="ml-auto"
					itemSize="3.5rem"
					rounded="full"
					segments={ranges}
					value={period}
					onValueChange={setPeriod}
				/>
			</header>
			<p className="overview-trend-caption">
				仅标出有记录的日期；同一行内，气泡越大数量越多。
			</p>
			<dl
				className="overview-trend-stats"
				aria-label={`近 ${period} 天指标，与前 ${period} 天相比`}
			>
				<TrendStat
					label="浏览"
					value={current.views}
					change={viewChange}
					direction={viewDirection}
				/>
				<TrendStat
					label="日均"
					value={Math.round(current.views / count)}
					change={viewChange}
					direction={viewDirection}
				/>
				<TrendStat
					label="新评论"
					value={currentComments}
					change={
						canCompareComments
							? formatOverviewDelta(currentComments, previousComments)
							: "无对比"
					}
					direction={
						canCompareComments && previousComments
							? currentComments - previousComments
							: 0
					}
				/>
				<TrendStat
					label="发布"
					value={current.published}
					change={`${newPublications > 0 ? "+" : ""}${newPublications}`}
					direction={newPublications}
				/>
			</dl>
			<OverviewBubbleTimeline
				key={period}
				days={days}
				today={data.today}
				totalLabel={`近 ${period} 天共 ${formatOverviewNumber(current.views)} 次浏览`}
			/>
		</article>
	);
}

/** 浏览趋势只切换本地日桶窗口；文章分布始终使用同一快照的累计浏览，不随周期重置。 */
export function OverviewTraffic({ data }: { data: OverviewData }) {
	return (
		<section aria-label="流量" className="overview-traffic">
			<TrafficTrend data={data} />
			{data.posts && (
				<OverviewArticleDistribution posts={data.posts} total={data.total_views} />
			)}
		</section>
	);
}
