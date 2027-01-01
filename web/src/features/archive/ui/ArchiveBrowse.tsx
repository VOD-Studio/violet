import type { PostBrowseFilter } from "@entities/post/model/types";
import { BLOG_SCOPE, markSharedSource } from "@shared/lib/view-transition";
import { LakeNotice, LakeRetry, Shimmer } from "@shared/ui/lake-page";
import { Shore, ShoreRow } from "@shared/ui/shore";
import { Link } from "@tanstack/react-router";
import { Skeleton, WaterButton } from "@violet/ui";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { useArchiveYear, useArchiveYears } from "../api/queries";
import type { ArchiveItem, ArchiveMonthCount } from "../model/types";
import styles from "./ArchiveBrowse.module.css";
import { MonthBuoys, monthId } from "./MonthBuoys";

/** 离视口还有这么远就开始取那一年。 */
const AHEAD = "200px";
/** 一行右边最多写几个标签。 */
/** 没加载的月份最多画几行占位，其余只留出高度。 */
const MAX_WAITING = 4;
const MAX_TAGS = 2;

/** 月份和篇数都按 UTC 分，和后端给的各月篇数一致。 */
const published = (item: ArchiveItem) => new Date(item.published_at);

interface ArchiveYearSectionProps {
	year: number;
	/** 这一年有文章的月份，倒序。 */
	months: readonly ArchiveMonthCount[];
	filter: PostBrowseFilter;
	/** 最近一年由服务端取好，其余的接近视口或被地址里的年份选中才取。 */
	initiallyActive: boolean;
}

function ArchiveYearSection({ year, months, filter, initiallyActive }: ArchiveYearSectionProps) {
	const ref = useRef<HTMLDivElement>(null);
	const [visible, setVisible] = useState(false);
	const { data, isError, isFetching, refetch } = useArchiveYear(
		year,
		filter,
		initiallyActive || visible,
	);
	useEffect(() => {
		if (initiallyActive || visible || !ref.current) return;
		const activateHash = () => {
			if (window.location.hash === `#year-${year}`) setVisible(true);
		};
		activateHash();
		window.addEventListener("hashchange", activateHash);
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) setVisible(true);
			},
			{ rootMargin: AHEAD },
		);
		observer.observe(ref.current);
		return () => {
			observer.disconnect();
			window.removeEventListener("hashchange", activateHash);
		};
	}, [initiallyActive, visible, year]);
	return (
		<div ref={ref} id={`year-${year}`} aria-busy={!data && !isError} className={styles.year}>
			<h2>
				{year}
				<small>{months.reduce((sum, { count }) => sum + count, 0)} 篇</small>
			</h2>
			{isError && !data ? (
				<div role="alert" className={styles.failed}>
					<p>这一年没加载出来</p>
					<WaterButton
						variant="soft"
						size="sm"
						loading={isFetching}
						onClick={() => void refetch()}
					>
						再试一次
					</WaterButton>
				</div>
			) : (
				months.map((month) => (
					<div key={month.month} id={monthId(month)} className={styles.month}>
						<h3>{month.month} 月</h3>
						{data ? (
							<ul>
								{data.items
									.filter(
										(item) => published(item).getUTCMonth() + 1 === month.month,
									)
									.map((item) => (
										<ArchiveRow key={item.id} item={item} />
									))}
							</ul>
						) : (
							<div
								aria-hidden="true"
								className={styles.reserved}
								style={{ "--count": month.count } as CSSProperties}
							>
								{Array.from(
									{ length: Math.min(month.count, MAX_WAITING) },
									(_, index) => (
										<div key={index} className={styles.waiting}>
											<Skeleton className="h-5 w-3/5" />
										</div>
									),
								)}
							</div>
						)}
					</div>
				))
			)}
		</div>
	);
}

function ArchiveRow({ item }: { item: ArchiveItem }) {
	return (
		<ShoreRow
			cover={item.cover_image}
			lead={<time dateTime={item.published_at}>{published(item).getUTCDate()}</time>}
			detail={item.tags?.length ? item.tags.slice(0, MAX_TAGS).join("，") : undefined}
		>
			<Link
				to="/blog/$slug"
				params={{ slug: item.slug }}
				onClick={() => markSharedSource("cover", item.slug, BLOG_SCOPE)}
			>
				{item.title}
			</Link>
		</ShoreRow>
	);
}

export interface ArchiveBrowseProps {
	/** 只列同时满足标签与来源的公开文章。 */
	filter: PostBrowseFilter;
	/** 筛选没有对得上的文章时，用它清掉筛选。 */
	onClearFilter?: () => void;
}

/** 归档：左边的岸上按年月排，右边一串水珠是月份。按年懒加载，首年在服务端就取好。 */
export function ArchiveBrowse({ filter, onClearFilter }: ArchiveBrowseProps) {
	const { data, isError, isFetching, refetch } = useArchiveYears(filter);
	if (isError && !data) {
		return <LakeRetry retrying={isFetching} onRetry={() => void refetch()} />;
	}
	if (!data) return <ArchivePending />;
	const { years, months } = data;
	if (!years.length) {
		return filter.tag ? (
			<LakeNotice
				title="没有对得上的"
				description="换个标签试试。"
				action={
					onClearFilter && <WaterButton onClick={onClearFilter}>清掉筛选</WaterButton>
				}
			/>
		) : (
			<LakeNotice title="还没有文章" description="发布以后会出现在这里。" />
		);
	}
	const scope = `${filter.tag ?? ""}:${filter.source ?? ""}`;
	return (
		<div className={styles.archive}>
			<Shore aria-label="归档" className={styles.shore}>
				{years.map((year, index) => (
					<ArchiveYearSection
						key={`${scope}:${year}`}
						year={year}
						months={months.filter((month) => month.year === year)}
						filter={filter}
						initiallyActive={index === 0}
					/>
				))}
			</Shore>
			<MonthBuoys key={scope} months={months} />
		</div>
	);
}

/** 归档还没取到时的占位。 */
export function ArchivePending() {
	return (
		<div role="status" aria-label="正在加载内容" aria-busy="true">
			<Shimmer className="h-155 w-[64%] rounded-[44px] max-[899px]:w-full" />
		</div>
	);
}
