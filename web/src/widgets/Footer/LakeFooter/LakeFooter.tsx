import { publicationsQueryOptions } from "@entities/publication/api/queries";
import { formatDate } from "@shared/lib/date";
import { springStop, springTo } from "@shared/lib/spring";
import { DEFAULT_ICP_HREF, resolvePoliceBeianHref } from "@shared/ui/site-footer";
import { useWaterScene, useWaterStage } from "@shared/ui/water-stage";
import { Wordmark } from "@shared/ui/wordmark";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { WaterButton } from "@violet/ui";
import { type PointerEvent, type Ref, useEffect, useRef, useState } from "react";
import { useSiteInfo } from "../use-site-info";
import { type BedLayout, createBedPainter } from "./bed-painter";
import { type Bubble, type Bubbles, createBubbles } from "./bubbles";
import styles from "./LakeFooter.module.css";

/** 水里最多浮这么多篇。 */
const BUBBLE_COUNT = 48;
/** 窄屏水面小，气泡多了挤在一起，手指也点不准。 */
const NARROW_BUBBLE_COUNT = 24;
/** 离页脚还有两屏多时开始下载底图和文章。 */
const APPROACH = "0px 0px 220% 0px";
/** 水线落在手写站名的这个高度，与样式里的 `--sunk` 一致。 */
const WATERLINE = { wide: 0.64, narrow: 0.66 };
const TIP_MARGIN = 14;

const COLUMNS = [
	{
		title: "写的",
		links: [
			{ label: "文章", to: "/blog" },
			{ label: "系列", to: "/blog/series" },
			{ label: "手记", to: "/journal" },
			{ label: "图集", to: "/galleries" },
		],
	},
	{
		title: "站里",
		links: [
			{ label: "推文", to: "/tweets" },
			{ label: "聊天", to: "/chat" },
			{ label: "项目", to: "/projects" },
			{ label: "友链", to: "/friends" },
		],
	},
] as const;

/** 沉在水里的页脚：往下滚就潜进湖里，一个气泡是一篇旧文章。需要放在 WaterStageProvider 里。 */
export function LakeFooter({ ref }: { ref?: Ref<HTMLElement> }) {
	const hostRef = useRef<HTMLDivElement>(null);
	const [near, setNear] = useState(false);

	useEffect(() => {
		const host = hostRef.current;
		if (!host || near) return;
		const observer = new IntersectionObserver(
			([entry]) => {
				if (entry?.isIntersecting) setNear(true);
			},
			{ rootMargin: APPROACH },
		);
		observer.observe(host);
		return () => observer.disconnect();
	}, [near]);

	return (
		<footer ref={ref} className={styles.footer}>
			<Deep hostRef={hostRef} near={near} />
		</footer>
	);
}

interface Tip {
	id: string;
	slug: string;
	title: string;
	published: string;
}

function Deep({
	hostRef,
	near,
}: {
	hostRef: React.RefObject<HTMLDivElement | null>;
	near: boolean;
}) {
	const wordRef = useRef<HTMLAnchorElement>(null);
	const tipRef = useRef<HTMLDivElement>(null);
	const bubblesRef = useRef<Bubbles | null>(null);
	const pointedRef = useRef<string | null>(null);
	const [tip, setTip] = useState<Tip | null>(null);
	const stage = useWaterStage();
	const navigate = useNavigate();
	const { data } = useQuery({
		...publicationsQueryOptions({ kind: "article", limit: BUBBLE_COUNT }),
		enabled: near,
	});
	const articles = data?.data ?? [];
	const ids = articles.map((article) => article.id).join();

	const layoutRef = useRef<BedLayout>({
		surface: 0,
		word: { x: 0, y: 0, width: 1, height: 1 },
		narrow: false,
	});
	const label = useRef({
		shown: 0,
		bubble: null as Bubble | null,
		paint: () => {
			const element = tipRef.current;
			const host = hostRef.current;
			const { shown, bubble } = label.current;
			if (!element || !host || !bubble) return;
			const { offsetWidth, offsetHeight } = element;
			const x = Math.min(
				host.clientWidth - offsetWidth - TIP_MARGIN,
				Math.max(TIP_MARGIN, bubble.x - offsetWidth / 2),
			);
			const y = bubble.y - bubble.radius - offsetHeight - 12;
			element.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${(0.82 + 0.18 * shown).toFixed(3)})`;
			element.style.opacity = Math.min(1, Math.max(0, shown)).toFixed(2);
		},
	});

	useEffect(() => {
		const host = hostRef.current;
		const word = wordRef.current;
		if (!host || !word) return;
		const measure = () => {
			const narrow = window.matchMedia("(max-width: 899px)").matches;
			const height = word.offsetHeight;
			layoutRef.current = {
				surface: word.offsetTop + height * (narrow ? WATERLINE.narrow : WATERLINE.wide),
				word: { x: word.offsetLeft, y: word.offsetTop, width: word.offsetWidth, height },
				narrow,
			};
		};
		measure();
		const resized = new ResizeObserver(measure);
		resized.observe(host);
		return () => resized.disconnect();
	}, [hostRef]);

	useEffect(() => {
		if (!ids) return;
		const count = layoutRef.current.narrow ? NARROW_BUBBLE_COUNT : BUBBLE_COUNT;
		const bubbles = createBubbles(ids.split(",").slice(0, count), (x) => {
			const bounds = hostRef.current?.getBoundingClientRect();
			if (bounds) stage?.drop(bounds.left + x, bounds.top + layoutRef.current.surface, 4);
		});
		bubblesRef.current = bubbles;
		return () => {
			bubbles.dispose();
			bubblesRef.current = null;
			pointedRef.current = null;
			label.current.bubble = null;
		};
	}, [ids, stage, hostRef]);

	useEffect(() => {
		const { current } = label;
		return () => springStop(current);
	}, []);

	useWaterScene(
		hostRef,
		{
			open: (gl, redraw) =>
				createBedPainter(gl, redraw, {
					layout: () => layoutRef.current,
					pointed: () => pointedRef.current,
					advance(elapsed) {
						const bubbles = bubblesRef.current;
						const host = hostRef.current;
						if (!bubbles || !host) return [];
						const { surface, narrow } = layoutRef.current;
						bubbles.move(elapsed, {
							width: host.clientWidth,
							surface,
							bottom: host.clientHeight - 40,
							narrow,
						});
						label.current.paint();
						return bubbles.bubbles;
					},
				}),
			maxRatio: 1.6,
			lively: true,
		},
		near,
	);

	const point = (bubble: Bubble | null) => {
		const id = bubble?.id ?? null;
		if (id === pointedRef.current) return;
		pointedRef.current = id;
		bubblesRef.current?.point(id);
		if (hostRef.current) hostRef.current.style.cursor = id ? "pointer" : "";
		const article = articles.find((item) => item.id === id);
		if (bubble && article) {
			label.current.bubble = bubble;
			setTip({
				id: article.id,
				slug: article.route_key,
				title: article.title,
				published: formatDate(article.published_at, "year-month", "", "Asia/Shanghai"),
			});
		}
		springTo(
			label.current,
			"shown",
			id ? 1 : 0,
			id ? { stiffness: 300, damping: 24 } : { stiffness: 500, damping: 44 },
		);
	};
	const under = (event: PointerEvent) => {
		const bounds = hostRef.current?.getBoundingClientRect();
		if (!bounds) return null;
		return (
			bubblesRef.current?.at(
				event.clientX - bounds.left,
				event.clientY - bounds.top,
				layoutRef.current.surface,
			) ?? null
		);
	};
	const open = (id: string) => {
		const article = articles.find((item) => item.id === id);
		if (article) void navigate({ to: "/blog/$slug", params: { slug: article.route_key } });
	};
	// 触屏先看题目，再点一下才打开
	const onPointerUp = (event: PointerEvent) => {
		if (event.button !== 0 || (event.target as HTMLElement).closest("a, button")) return;
		const bubble = under(event);
		if (bubble && (event.pointerType === "mouse" || bubble.id === pointedRef.current)) {
			open(bubble.id);
			return;
		}
		point(bubble);
		const top = hostRef.current?.getBoundingClientRect().top ?? 0;
		if (!bubble && event.clientY - top > layoutRef.current.surface - 30) {
			stage?.drop(event.clientX, event.clientY, 9);
		}
	};

	return (
		<div
			className={styles.deep}
			onPointerMove={(event) => {
				if (event.pointerType === "touch") return;
				const target = event.target as HTMLElement;
				point(target.closest("a:not([data-word]), button") ? null : under(event));
			}}
			onPointerLeave={(event) => {
				if (event.pointerType !== "touch") point(null);
			}}
			onPointerUp={onPointerUp}
		>
			<div ref={hostRef} aria-hidden="true" className={styles.water} />
			<div className={styles.top}>
				<section>
					<h2 className={styles.heading}>旧文章都在水里</h2>
					<p className="mt-1.5 mb-4.5 text-muted-foreground">
						一个气泡是一篇，碰一下就看见题目。
					</p>
					<WaterButton asChild variant="soft">
						<Link to="/blog/archive">按月份找</Link>
					</WaterButton>
				</section>
				<FooterNav />
				<SiteMeta />
			</div>
			<Link
				ref={wordRef}
				to="/"
				data-word=""
				aria-label="回到首页顶上"
				className={styles.word}
				onPointerEnter={(event) => {
					const top = hostRef.current?.getBoundingClientRect().top;
					if (event.pointerType === "touch" || top === undefined) return;
					stage?.drop(event.clientX, top + layoutRef.current.surface, 11);
				}}
				onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
			>
				<Wordmark className={styles.letters} />
			</Link>
			<nav aria-label="水里的文章" className={styles.list}>
				{articles.map((article) => (
					<Link
						key={article.id}
						to="/blog/$slug"
						params={{ slug: article.route_key }}
						onFocus={() =>
							point(
								bubblesRef.current?.bubbles.find(({ id }) => id === article.id) ??
									null,
							)
						}
						onBlur={() => point(null)}
					>
						{article.title}
					</Link>
				))}
			</nav>
			<div ref={tipRef} aria-hidden="true" className={styles.tip}>
				{tip?.title}
				<small className="block font-normal text-[0.8125rem] text-muted-foreground">
					{tip?.published}
				</small>
			</div>
		</div>
	);
}

function FooterNav() {
	const { githubHref, rssHref } = useSiteInfo();
	return (
		<nav aria-label="页脚" className={styles.nav}>
			{COLUMNS.map(({ title, links }) => (
				<div key={title}>
					<b>{title}</b>
					{links.map(({ label, to }) => (
						<Link key={to} to={to}>
							{label}
						</Link>
					))}
				</div>
			))}
			<div>
				<b>找到我</b>
				{githubHref && (
					<a href={githubHref} target="_blank" rel="noopener noreferrer">
						GitHub
					</a>
				)}
				<a href={rssHref ?? "/feed.xml"}>RSS 订阅</a>
				<Link to="/about">关于</Link>
			</div>
		</nav>
	);
}

/** 域名、版权和备案号，没填的不出现。 */
function SiteMeta() {
	const { domain, icpNumber, policeBeian, copyright } = useSiteInfo();
	return (
		<p className={styles.meta}>
			{domain && <span>{domain}</span>}
			{copyright && <span>{copyright}</span>}
			{icpNumber && (
				<a href={DEFAULT_ICP_HREF} target="_blank" rel="noopener noreferrer">
					{icpNumber}
				</a>
			)}
			{policeBeian && (
				<a
					href={resolvePoliceBeianHref(policeBeian)}
					target="_blank"
					rel="noopener noreferrer"
				>
					{policeBeian}
				</a>
			)}
		</p>
	);
}
