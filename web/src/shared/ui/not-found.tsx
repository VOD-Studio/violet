import { Link } from "@tanstack/react-router";
import { WaterButton } from "@violet/ui";
import { cn } from "cn";
import styles from "./not-found.module.css";

/** 倒影从上到下切成几条，越往下越厚、越淡，各晃各的。 */
const STRIPS = Array.from({ length: 11 }, (_, index) => ({
	top: index * 11 + (index * (index - 1)) / 2,
	height: 11 + index,
	opacity: (0.5 * (1 - index / 12)).toFixed(2),
	delay: `${(-index * 0.42).toFixed(2)}s`,
}));

export interface NotFoundProps {
	className?: string;
	/** 打开全站搜索；省略时不显示「找找看」。 */
	onSearch?: () => void;
}

/** 找不到页面：404 泡在水里，水下是它的倒影，下面给回首页和搜索两个出口。 */
export default function NotFound({ className, onSearch }: NotFoundProps) {
	return (
		<main className={cn(styles.page, className)}>
			<div aria-hidden="true" className={styles.above}>
				404
			</div>
			<div aria-hidden="true" className={styles.below}>
				{STRIPS.map((strip) => (
					<i
						key={strip.top}
						style={{
							top: strip.top,
							height: strip.height,
							opacity: strip.opacity,
							animationDelay: strip.delay,
						}}
					>
						<b style={{ top: -strip.top }}>404</b>
					</i>
				))}
			</div>
			<h1>这一页不在这里</h1>
			<p>可能搬走了，也可能从来没有过。</p>
			<div className={styles.actions}>
				<WaterButton asChild>
					<Link to="/">回首页</Link>
				</WaterButton>
				{onSearch && (
					<WaterButton variant="soft" onClick={onSearch}>
						找找看
					</WaterButton>
				)}
			</div>
		</main>
	);
}
