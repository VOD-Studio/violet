import { WaterButton } from "@violet/ui";
import type { GardenGrowth } from "../model/growth";
import styles from "./About.module.css";

export interface GrowthMissingProps {
	growth: GardenGrowth | undefined;
	retrying: boolean;
	onRetry: () => void;
}

/** 水位画不出来时代替那张图的一行，页面其余部分照常。 */
export function GrowthMissing({ growth, retrying, onRetry }: GrowthMissingProps) {
	return (
		<div role="status" className={styles.missing}>
			<p>{reason(growth)}</p>
			<WaterButton variant="soft" loading={retrying} onClick={onRetry}>
				再试一次
			</WaterButton>
		</div>
	);
}

/** 第一次同步没做完之前，空白不代表没有提交，不能说成还没开始。 */
function reason(growth: GardenGrowth | undefined) {
	if (!growth) return "提交记录这会儿取不到，下面的都还在。";
	if (growth.history_complete) return "仓库里还没有提交。";
	switch (growth.health.state) {
		case "unconfigured":
			return "还没有说这个站的代码在哪个仓库。";
		case "failed":
			return "提交记录没同步成，下面的都还在。";
		case "limited":
			return "GitHub 暂时不让多取，晚点再来看。";
		default:
			return "正在把以前的提交补进来，好了就会画出来。";
	}
}
