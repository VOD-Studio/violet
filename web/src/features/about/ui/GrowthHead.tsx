import { Link } from "@tanstack/react-router";
import { WaterButton } from "@violet/ui";
import {
	type GardenGrowth,
	type GrowthPeriod,
	growthDay,
	growthNumber,
	growthShortDay,
} from "../model/growth";
import styles from "./About.module.css";

export interface GrowthHeadProps {
	growth: GardenGrowth | undefined;
	/** 当前画出来的那一段；没有能画的记录时为 null。 */
	period: GrowthPeriod | null;
}

/** 页头：这片湖涨了多少天的水、第一次提交和第一版，记录很长时在右边换一段。 */
export function GrowthHead({ growth, period }: GrowthHeadProps) {
	const days = growth?.elapsed_days ?? null;
	return (
		<header className={styles.head}>
			<div>
				<h1>{title(growth, days)}</h1>
				{growth && period && <Beginning growth={growth} />}
				{growth?.history_complete && !period && (
					<p>第一次提交以后，这里会一周一周地记下来。</p>
				)}
				{growth && period && growth.health.state === "stale" && (
					<p role="status">{staleMessage(growth.health.reason)}</p>
				)}
			</div>
			{period && (period.previous || period.next) && (
				<nav aria-label="换一段时间">
					<Turn to={period.previous} label="更早的" />
					<Turn to={period.next} label="更近的" />
				</nav>
			)}
		</header>
	);
}

function title(growth: GardenGrowth | undefined, days: number | null) {
	if (days !== null) return `这片湖，涨了 ${growthNumber(days)} 天的水`;
	return growth?.history_complete ? "这片湖刚有水" : "这片湖一直在涨水";
}

function Beginning({ growth }: { growth: GardenGrowth }) {
	const today = growthDay(growth.today);
	const first = growth.first_commit;
	const release = growth.releases.at(-1);
	return (
		<p>
			{first && (
				<a
					className={styles.begun}
					href={first.url}
					aria-label={`第一次提交：${first.title}`}
				>
					{growthShortDay(growthDay(first.occurred_at), today)}第一次提交
				</a>
			)}
			{first && release && "，"}
			{release && (
				<a
					className={styles.begun}
					href={release.url}
					aria-label={`第一版：${release.tag}`}
				>
					{growthShortDay(growthDay(release.occurred_at), today)}发出第一版
				</a>
			)}
			。水面高低是那一周提交了多少次，水里的圈是发出去的版本。
		</p>
	);
}

function Turn({ to, label }: { to: string | undefined; label: string }) {
	if (!to) return null;
	return (
		<WaterButton asChild variant="soft">
			<Link to="/about" search={{ growth: to }} resetScroll={false}>
				{label}
			</Link>
		</WaterButton>
	);
}

/** 图还能看，只是不是最新的。 */
function staleMessage(reason: GardenGrowth["health"]["reason"]) {
	return reason === "limited"
		? "GitHub 暂时不让多取，现在是上次同步到的。"
		: "这会儿没同步成，现在是上次同步到的。";
}
