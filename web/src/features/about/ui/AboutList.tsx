import { iconProps } from "@violet/ui";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./About.module.css";

export interface AboutListProps {
	id: string;
	title: string;
	/** 代替列表的一句话：没有内容，或没取到。 */
	note?: ReactNode;
	loading?: boolean;
	children: ReactNode;
	/** 列表最后通往全部的那个链接，由调用方给出去处。 */
	more: ReactNode;
}

/** 「最近发的版」「正在做」共用的一栏：标题、几行链接、全部。 */
export function AboutList({ id, title, note, loading = false, children, more }: AboutListProps) {
	return (
		<section aria-labelledby={id} aria-busy={loading || undefined} className={styles.list}>
			<h2 id={id}>{title}</h2>
			{note ? <div className={styles.quiet}>{note}</div> : <ul>{children}</ul>}
			{more}
		</section>
	);
}

/** 「全部……」后面的箭头。 */
export function MoreArrow() {
	return <ChevronRight {...iconProps(16)} aria-hidden="true" />;
}
