import type { ReactNode } from "react";
import styles from "./ShoreList.module.css";

export interface ShoreRowProps {
	/** 封面地址，没有封面传空串；省略时这一行只漫水，不漂封面过来。 */
	cover?: string;
	/** 左边的序号或日期。 */
	lead: ReactNode;
	/** 右边的小字，窄屏不显示。 */
	detail?: ReactNode;
	/** 标题，里面放一个链接，整行都会成为它的点击区域。 */
	children: ReactNode;
}

/** 岸上的一行，放在 `Shore` 里的列表中。 */
export function ShoreRow({ cover, lead, detail, children }: ShoreRowProps) {
	return (
		<li data-shore-row="" data-shore-cover={cover} className={styles.row}>
			<span className={styles.lead}>{lead}</span>
			<span className={styles.title}>{children}</span>
			{detail && <span className={styles.detail}>{detail}</span>}
		</li>
	);
}
