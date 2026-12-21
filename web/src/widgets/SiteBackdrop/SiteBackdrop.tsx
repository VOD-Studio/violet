import { SeasonBackdrop } from "@features/seasonal-decor/ui/SeasonBackdrop";

import styles from "./SiteBackdrop.module.css";

/**
 * 前台固定背景：仅保留季节装饰，不叠磨砂窗画布。
 *
 * @remarks 须挂在建立层叠上下文（isolate）的前台壳层内：负 z-index 让它位于壳层画布之上、
 * 页面内容之下；不透明的卡片与页脚自然遮住它。
 */
export default function SiteBackdrop() {
	return (
		<div aria-hidden className={styles.backdrop}>
			<SeasonBackdrop />
		</div>
	);
}
