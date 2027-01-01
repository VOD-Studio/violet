import type { Release, ReleaseCategory } from "@shared/api/releases";
import { formatRecentDate } from "@shared/lib/date";
import { WaterButton } from "@violet/ui";
import { useState } from "react";
import { versionAnchorId } from "../lib/version-anchor";
import { cleanItem, groupItems } from "../model/clean-item";
import styles from "./Changelog.module.css";

/** 一类改动超过这么多条先收起来。 */
const SHOWN = 6;

/** 一个版本：版本号、日期和分好类的改动。 */
export function ReleaseArticle({ release, current }: { release: Release; current: boolean }) {
	return (
		<article id={versionAnchorId(release.tag)} className={styles.release}>
			<header>
				<h2>{release.tag}</h2>
				{current && <span className={styles.tag}>当前版本</span>}
				{release.breaking && (
					<span className={styles.tag} data-tone="warn">
						有不兼容的改动
					</span>
				)}
				{release.published_at && (
					<time dateTime={release.published_at} suppressHydrationWarning>
						{formatRecentDate(release.published_at)}
					</time>
				)}
			</header>
			{release.categories.map((category) => (
				<Category key={category.label} category={category} />
			))}
		</article>
	);
}

/** 先截断再按模块分组，收起时每组只剩看得见的几条。 */
function Category({ category }: { category: ReleaseCategory }) {
	const [open, setOpen] = useState(false);
	const { label, items } = category;
	const long = items.length > SHOWN;
	const groups = groupItems((open ? items : items.slice(0, SHOWN)).map(cleanItem));
	return (
		<section className={styles.category}>
			<h3>
				{label}
				<small>{items.length}</small>
			</h3>
			{groups.map((group) => (
				<div key={group.scope ?? ""} className={styles.group}>
					<h4>{group.scope}</h4>
					<ul>
						{group.items.map((item, index) => (
							<li key={index}>
								{item.text}
								{item.refs.map((ref) => (
									<a
										key={ref.label}
										href={ref.url}
										target="_blank"
										rel="noreferrer"
									>
										{ref.label}
									</a>
								))}
							</li>
						))}
					</ul>
				</div>
			))}
			{long && (
				<WaterButton
					variant="soft"
					aria-expanded={open}
					className={styles.toggle}
					onClick={() => setOpen(!open)}
				>
					{open ? "收起" : `展开全部 ${items.length} 条`}
				</WaterButton>
			)}
		</section>
	);
}
