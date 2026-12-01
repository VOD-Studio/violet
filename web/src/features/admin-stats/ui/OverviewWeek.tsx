import { iconProps } from "@violet/ui";
import { Activity } from "lucide-react";
import type { CSSProperties } from "react";
import { formatOverviewNumber } from "../lib/metrics";
import type { OverviewDay } from "../model/overview";
import { OverviewDelta } from "./OverviewMetrics";
import { OverviewNumber } from "./OverviewNumber";

/** 柱上常显每日读数，最后一根是服务端的今天，不按客户端时区重新分桶。 */
export function OverviewWeek({ days }: { days: OverviewDay[] }) {
	const week = days.slice(-7);
	const total = week.reduce((sum, day) => sum + day.views, 0);
	const previous = days.slice(-14, -7).reduce((sum, day) => sum + day.views, 0);
	const peak = Math.max(1, ...week.map((day) => day.views));
	return (
		<article className="overview-card" aria-label="近 7 天">
			<h2 className="overview-card-heading">
				<Activity {...iconProps(16)} />近 7 天
				<span className="overview-trailing">每日浏览</span>
			</h2>
			<div className="overview-reading">
				<b>
					<OverviewNumber value={total} />
				</b>
				<OverviewDelta value={total} previous={previous} />
			</div>
			<ol className="overview-week-bars" aria-label="最近七天逐日浏览">
				{week.map((day, i) => (
					<li
						key={day.date}
						style={
							{
								"--height": `${(day.views / peak) * 100}%`,
								"--i": i,
							} as CSSProperties
						}
						title={`${day.date}：${formatOverviewNumber(day.views)} 次浏览`}
					>
						<div>
							<span>{formatOverviewNumber(day.views)}</span>
							<i data-peak={day.views === peak || undefined} />
						</div>
						<time dateTime={day.date}>
							<span className="sr-only">{day.date}</span>
							<span aria-hidden="true">
								{i === week.length - 1 ? "今天" : Number(day.date.slice(-2))}
							</span>
						</time>
					</li>
				))}
			</ol>
		</article>
	);
}
