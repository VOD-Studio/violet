import { useCountUp } from "@shared/hooks/use-count-up";
import { Shimmer } from "@shared/ui/lake-page";
import { usePublicStats } from "../api/queries";
import { compactCount } from "../lib/compact-count";
import styles from "./About.module.css";

/** 正文旁边的三个数：文章、字数、评论。没取到时整块不显示。 */
export function LiveStatsSection() {
	const { data, isPending } = usePublicStats();
	if (isPending) return <Shimmer className={styles.statsLoading} />;
	if (!data) return null;
	const items = [
		{ label: "篇文章", value: data.posts_count },
		{ label: "个字", value: data.total_words },
		{ label: "条评论", value: data.comments_count },
	];
	return (
		<ul aria-label="站点数字" className={styles.stats}>
			{items.map((item) => (
				<li key={item.label}>
					<CountUp to={item.value} />
					{item.label}
				</li>
			))}
		</ul>
	);
}

function CountUp({ to }: { to: number }) {
	return <b>{compactCount(useCountUp(to, 900))}</b>;
}
