import { Link } from "@tanstack/react-router";
import { iconProps } from "@violet/ui";
import { Globe } from "lucide-react";
import { type ReactElement, useMemo, useState } from "react";
import { formatOverviewNumber } from "../lib/metrics";
import type { OverviewPostTotals } from "../model/overview";
import { OverviewNumber } from "./OverviewNumber";

// 九条等距半圆弧按弧长取样，共 287 点；份额只改变分区，不改变坐标和扫入次序。
const dots = Array.from({ length: 9 }, (_, ring) => {
	const radius = 64 + ring * 10.5;
	const count = Math.floor((Math.PI * radius) / 10.6) + 1;
	return Array.from({ length: count }, (_, column) => {
		const fraction = column / (count - 1);
		const angle = Math.PI * (1 - fraction);
		return {
			fraction,
			circle: (
				<circle
					key={`${ring}-${column}`}
					cx={150 + radius * Math.cos(angle)}
					cy={150 - radius * Math.sin(angle)}
					r={2 + ring * 0.21}
					fillOpacity={0.42 + ring * 0.0725}
					style={{ animationDelay: `${Math.round(fraction * 760 + ring * 26 + 520)}ms` }}
				/>
			),
		};
	});
}).flat();

interface ArticleSlice {
	key: string;
	title: string;
	views: number;
	slug: string | null;
	color: number;
}

function articleSlices(posts: OverviewPostTotals, total: number): ArticleSlice[] {
	const articles = posts.top.slice(0, 3);
	const otherViews = total - articles.reduce((sum, post) => sum + post.views, 0);
	return [
		...articles.map((post, index) => ({
			key: post.id,
			title: post.title,
			views: post.views,
			slug: post.slug,
			color: index,
		})),
		{
			key: "other",
			title: `其他 ${formatOverviewNumber(posts.published - articles.length)} 篇`,
			views: otherViews,
			slug: null,
			color: 3,
		},
	];
}

function distributeDots(slices: ArticleSlice[], total: number) {
	const groups: ReactElement[][] = slices.map(() => []);
	if (!total) return groups;
	let sum = 0;
	const ends = slices.map(({ views }) => (sum += views));
	for (const dot of dots) {
		// 右端点属于最后一个非空分区，即使「其他」恰好是零。
		const index = ends.findIndex((end) =>
			dot.fraction === 1 ? end === total : end > total * dot.fraction,
		);
		if (index >= 0) groups[index].push(dot.circle);
	}
	return groups;
}

const percent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 1 });

function shareLabel(views: number, total: number) {
	if (!total) return "—";
	const ratio = views / total;
	return ratio > 0 && ratio < 0.001 ? "<0.1%" : percent.format(ratio);
}

/** 高亮以文章为单位；每项链接指向公开原文，「其他」保留已发布文章列表入口。 */
export function OverviewArticleDistribution({
	posts,
	total,
}: {
	posts: OverviewPostTotals;
	total: number;
}) {
	const slices = useMemo(() => articleSlices(posts, total), [posts, total]);
	const groups = useMemo(() => distributeDots(slices, total), [slices, total]);
	const [hovered, setHovered] = useState<string | null>(null);
	const [focused, setFocused] = useState<string | null>(null);
	const active = hovered ?? focused;
	const selected = slices.find((slice) => slice.key === active);
	const description = selected
		? `高亮：${selected.title}，${formatOverviewNumber(selected.views)} 次浏览，占 ${shareLabel(selected.views, total)}`
		: `已发布文章累计 ${formatOverviewNumber(total)} 次浏览，分布见下方图例`;
	return (
		<article className="overview-card overview-distribution" aria-label="浏览去向">
			<header className="overview-card-heading">
				<Globe {...iconProps(16)} aria-hidden="true" />
				<h2>浏览去向</h2>
				<span className="overview-card-meta ml-auto">累计 · 按文章</span>
			</header>
			<div className="overview-article-arc">
				<svg
					viewBox="0 0 300 158"
					role="img"
					aria-label={total ? description : "已发布文章尚无浏览"}
				>
					<title>已发布文章累计浏览分布</title>
					{slices.map((slice, index) => (
						<g
							key={slice.key}
							data-color={slice.color}
							data-dim={active !== null && active !== slice.key}
						>
							{groups[index]}
						</g>
					))}
				</svg>
				<div className="overview-article-center">
					<span>累计浏览</span>
					<b>
						<OverviewNumber value={total} />
					</b>
				</div>
			</div>
			{!total && <p className="overview-trend-caption text-center">尚无文章浏览记录</p>}
			<ul className="overview-article-legend">
				{slices.map((slice) => {
					const content = (
						<>
							<i aria-hidden="true" />
							<span>{slice.title}</span>
							<em>{formatOverviewNumber(slice.views)}</em>
							<b>{shareLabel(slice.views, total)}</b>
						</>
					);
					const interactions = {
						onMouseEnter: () => setHovered(slice.key),
						onMouseLeave: () => setHovered(null),
						onFocus: () => {
							setHovered(null);
							setFocused(slice.key);
						},
						onBlur: () => setFocused(null),
						title: slice.title,
					};
					return (
						<li
							key={slice.key}
							data-color={slice.color}
							data-dim={active !== null && active !== slice.key}
						>
							{slice.slug !== null ? (
								<Link
									to="/blog/$slug"
									params={{ slug: slice.slug }}
									{...interactions}
								>
									{content}
								</Link>
							) : (
								<Link
									to="/admin/posts"
									search={{ status: "published" }}
									{...interactions}
								>
									{content}
								</Link>
							)}
						</li>
					);
				})}
			</ul>
		</article>
	);
}
