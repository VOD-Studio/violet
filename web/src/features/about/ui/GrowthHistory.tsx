import {
	type GrowthPeriod,
	type GrowthRelease,
	growthDay,
	growthNumber,
	growthShortDay,
	growthWeekLabel,
} from "../model/growth";
import styles from "./About.module.css";

/** 图上这一段的文字版：一周一行，每个版本都有链接，不用脚本。 */
export function GrowthHistory({ period }: { period: GrowthPeriod }) {
	return (
		<details className={styles.history}>
			<summary>逐周查看记录</summary>
			<ol aria-label="当前时段逐周记录">
				{period.weeks.map((week) => (
					<li key={week.start}>
						<strong>{growthWeekLabel(week, period.today)}</strong>
						<span>{growthNumber(week.commitCount)} 次提交</span>
						<Releases releases={week.releases} today={period.today} />
					</li>
				))}
			</ol>
		</details>
	);
}

function Releases({ releases, today }: { releases: GrowthRelease[]; today: number }) {
	if (releases.length === 0) return null;
	return (
		<ul aria-label="该周发布的版本">
			{releases.map((release) => (
				<li key={release.url}>
					<a href={release.url}>{release.tag}</a>
					<time dateTime={release.occurred_at}>
						{growthShortDay(growthDay(release.occurred_at), today)}
					</time>
				</li>
			))}
		</ul>
	);
}
