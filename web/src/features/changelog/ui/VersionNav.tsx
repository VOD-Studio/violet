import { formatRecentDate } from "@shared/lib/date";
import { useEffect, useRef } from "react";
import { versionAnchorId } from "../lib/version-anchor";
import styles from "./Changelog.module.css";

/** 目录里的一版。 */
export interface VersionNavItem {
	tag: string;
	published_at: string;
}

export interface VersionNavProps {
	items: VersionNavItem[];
	/** 正在看的那一版的锚点。 */
	activeId: string | null;
	onJump: (tag: string) => void;
	/** 还有没列出来的版本时给出，点了往下再列一些。 */
	onMore?: () => void;
}

/** 版本目录：宽屏粘在左边，窄屏是上面可以横着滑的一行。 */
export function VersionNav({ items, activeId, onJump, onMore }: VersionNavProps) {
	const ref = useRef<HTMLElement>(null);

	// 只滚目录自己；用 scrollIntoView 会连页面一起带走
	useEffect(() => {
		const nav = ref.current;
		const current = nav?.querySelector<HTMLElement>('[aria-current="true"]');
		if (!activeId || !nav || !current) return;
		nav.scrollTo({
			left: current.offsetLeft - 20,
			top: current.offsetTop - nav.clientHeight / 2,
			behavior: "smooth",
		});
	}, [activeId]);

	return (
		<nav ref={ref} aria-label="版本目录" className={styles.nav}>
			{items.map(({ tag, published_at }) => (
				<button
					key={tag}
					type="button"
					aria-current={activeId === versionAnchorId(tag) || undefined}
					onClick={() => onJump(tag)}
				>
					<b>{tag}</b>
					{published_at && (
						<small suppressHydrationWarning>{formatRecentDate(published_at)}</small>
					)}
				</button>
			))}
			{onMore && (
				<button type="button" className={styles.older} onClick={onMore}>
					更早的版本
				</button>
			)}
		</nav>
	);
}
