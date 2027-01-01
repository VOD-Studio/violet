import { Shimmer } from "@shared/ui/lake-page";
import styles from "./Friends.module.css";

/** 公开友链的加载占位。 */
export function FriendsSkeleton() {
	return (
		<div role="status" aria-label="正在加载友链" className={styles.grid}>
			{Array.from({ length: 6 }, (_, index) => (
				<Shimmer key={index} className={styles.placeholder} />
			))}
		</div>
	);
}
