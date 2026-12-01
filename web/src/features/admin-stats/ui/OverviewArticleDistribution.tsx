import { Link } from "@tanstack/react-router";
import { iconProps } from "@violet/ui";
import { Globe } from "lucide-react";
import { type PointerEvent, type ReactElement, useMemo, useState } from "react";
import { formatOverviewNumber } from "../lib/metrics";
import type { OverviewPostTotals } from "../model/overview";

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

/** 点阵和图例共用文章分区；命中带不随圆点的入场或悬停动画移动。 */
interface ArticleSector extends ArticleSlice {
	/** 截至本分区的累计浏览量，用于将圆点落到唯一分区。 */
	endViews: number;
	dots: ReactElement[];
	/** 零浏览没有可命中的弧段，但仍保留图例。 */
	hitPath: string | null;
	/** 沿本扇区的角平分线抽出点阵，命中带仍留在原处。 */
	pullTransform: string;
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

// 命中带覆盖半径 64–148 的九圈圆点及最外圈的点边缘。
const HIT_RADIUS = 106;
const HIT_WIDTH = 92;

function arcPoint(fraction: number) {
	const angle = Math.PI * fraction;
	return `${150 - HIT_RADIUS * Math.cos(angle)},${150 - HIT_RADIUS * Math.sin(angle)}`;
}

function articleSectors(posts: OverviewPostTotals, total: number) {
	let endViews = 0;
	const sectors = articleSlices(posts, total).map<ArticleSector>((slice) => {
		const start = endViews;
		endViews += slice.views;
		const middle = total ? ((start + endViews) / (2 * total)) * Math.PI : 0;
		const hitPath =
			total > 0 && slice.views > 0
				? `M${arcPoint(start / total)}A${HIT_RADIUS},${HIT_RADIUS} 0 0 1 ${arcPoint(endViews / total)}`
				: null;
		const pullTransform = `translate(${-7 * Math.cos(middle)} ${-7 * Math.sin(middle)})`;
		return { ...slice, endViews, dots: [], hitPath, pullTransform };
	});
	if (!total) return sectors;
	for (const dot of dots) {
		// 右端点属于最后一个非空分区，即使「其他」恰好是零。
		const sector = sectors.find(({ endViews }) =>
			dot.fraction === 1 ? endViews === total : endViews > total * dot.fraction,
		);
		sector?.dots.push(dot.circle);
	}
	return sectors;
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
	const sectors = useMemo(() => articleSectors(posts, total), [posts, total]);
	const [hovered, setHovered] = useState<string | null>(null);
	const [focused, setFocused] = useState<string | null>(null);
	const active = hovered ?? focused;
	const selected = sectors.find((sector) => sector.key === active);
	const readingLabel = !selected
		? "累计浏览"
		: selected.slug === null
			? "其他文章浏览"
			: "本篇浏览";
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
					{sectors.map((slice) => (
						<g
							key={slice.key}
							data-color={slice.color}
							transform={active === slice.key ? slice.pullTransform : undefined}
						>
							{slice.dots}
						</g>
					))}
					{sectors.map(({ key, hitPath }) =>
						hitPath ? (
							<path
								key={key}
								d={hitPath}
								fill="none"
								stroke="transparent"
								strokeWidth={HIT_WIDTH}
								onPointerEnter={(event) => {
									if (event.pointerType !== "touch") setHovered(key);
								}}
								onPointerLeave={() => setHovered(null)}
							/>
						) : null,
					)}
				</svg>
				<div className="overview-article-center">
					<span>{readingLabel}</span>
					<b>{formatOverviewNumber(selected?.views ?? total)}</b>
				</div>
			</div>
			{!total && <p className="overview-trend-caption text-center">尚无文章浏览记录</p>}
			<ul className="overview-article-legend">
				{sectors.map((slice) => {
					const content = (
						<>
							<i aria-hidden="true" />
							<span>{slice.title}</span>
							<em>{formatOverviewNumber(slice.views)}</em>
							<b>{shareLabel(slice.views, total)}</b>
						</>
					);
					const interactions = {
						onPointerEnter: (event: PointerEvent<HTMLAnchorElement>) => {
							if (event.pointerType !== "touch") setHovered(slice.key);
						},
						onPointerLeave: () => setHovered(null),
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
							data-active={active === slice.key || undefined}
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
