import type { Post } from "@entities/post/model/types";
import { parseCrop } from "@shared/lib/crop-url";
import { contentImageUrl } from "@shared/lib/image-url";
import { springStop, springTo } from "@shared/lib/spring";
import { BLOG_SCOPE, markSharedSource } from "@shared/lib/view-transition";
import { useWaterScene, useWaterStage } from "@shared/ui/water-stage";
import { Link, useNavigate } from "@tanstack/react-router";
import { WaterButton } from "@violet/ui";
import {
	type PointerEvent,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { homeDate } from "../model/display";
import { heroKicker, titleParts } from "../model/hero-posts";
import { type CoverMotion, createCoverMotion } from "./cover-motion";
import styles from "./Hero.module.css";
import { createMirrorPainter, type MirrorItem } from "./mirror-painter";
import { PostCover } from "./PostCover";

/** 换位的封面落到水边时荡开一圈，毫秒。 */
const LANDING = 260;
/** 横着划过这么多像素算换一篇。 */
const SWIPE = 44;
/** 首屏还看得见时，左右方向键换一篇。 */
const KEYS_WITHIN = 240;
/** 倒影在水里晃，用小图就够。 */
const MIRROR_WIDTH = 480;
/** 封面按高度铺满，16:9 的整张图最宽显示多少像素。 */
const FRONT_WIDTH = 860;
const SMALL_WIDTH = 240;
const FRONT_WIDTHS = [480, 860, 1290, 1720, 2580];

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

const isNarrow = () => window.matchMedia("(max-width: 899px)").matches;

/** 选中的一篇换到最前面：宽屏和它互换位置，窄屏整排往前挪。 */
function bringToFront(order: readonly string[], id: string): string[] {
	const index = order.indexOf(id);
	if (index <= 0) return [...order];
	if (isNarrow()) return [...order.slice(index), ...order.slice(0, index)];
	return order.map((item, at) => (at === 0 ? id : at === index ? order[0] : item));
}

/** 首屏：几张封面立在水边，点一张小的换到最前面，点最前面的打开文章。 */
export function Hero({ posts }: { posts: Post[] }) {
	const [order, setOrder] = useState(() => posts.map((post) => post.id));
	const byId = new Map(posts.map((post) => [post.id, post]));
	// 数据刷新后换了几篇时，留下的保持原位
	const current = [
		...order.filter((id) => byId.has(id)),
		...posts.map((post) => post.id).filter((id) => !order.includes(id)),
	];
	const front = byId.get(current[0]) as Post;
	const rowRef = useRef<HTMLDivElement>(null);
	const mirrorRef = useRef<HTMLDivElement>(null);
	const motionRef = useRef<CoverMotion | null>(null);
	const stage = useWaterStage();
	const navigate = useNavigate();

	const mirrored = (): MirrorItem[] =>
		posts.flatMap((post) => {
			const pose = motionRef.current?.pose(post.id);
			if (!pose) return [];
			return {
				key: post.id,
				source: post.cover_image
					? contentImageUrl(post.cover_image, { width: MIRROR_WIDTH })
					: null,
				crop: parseCrop(post.cover_image),
				x: pose.x,
				width: pose.width,
				height: pose.height,
				sunk: Math.min(pose.height, Math.max(0, pose.sunk)),
			};
		});
	const mirrorScene = useWaterScene(mirrorRef, {
		open: (gl, redraw) => createMirrorPainter(gl, redraw, mirrored),
		maxRatio: 2,
	});

	const splash = useEffectEvent((x: number, strength: number) => {
		const row = rowRef.current?.getBoundingClientRect();
		if (row) stage?.drop(row.left + x, row.bottom, strength);
	});

	useIsomorphicLayoutEffect(() => {
		const row = rowRef.current;
		if (!row) return;
		const motion = createCoverMotion(row, {
			onMove: () => mirrorScene.current?.redraw(),
			splash: (x, strength) => splash(x, strength),
		});
		motionRef.current = motion;
		motion.sync();
		const resized = new ResizeObserver(() => motion.resize());
		resized.observe(row);
		return () => {
			resized.disconnect();
			motion.dispose();
			motionRef.current = null;
		};
	}, [mirrorScene]);

	const arrangement = current.join();
	useIsomorphicLayoutEffect(() => {
		motionRef.current?.sync();
	}, [arrangement]);

	const pick = (id: string) => {
		if (id === front.id) return;
		setOrder(bringToFront(current, id));
		motionRef.current?.splashFront(LANDING);
	};
	const step = (by: 1 | -1) => {
		const ids = posts.map((post) => post.id);
		pick(ids[(ids.indexOf(front.id) + by + ids.length) % ids.length]);
	};
	const open = (post: Post) => {
		markSharedSource("cover", post.slug, BLOG_SCOPE);
		void navigate({ to: "/blog/$slug", params: { slug: post.slug } });
	};

	const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
		if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
		if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
		if (window.scrollY >= KEYS_WITHIN) return;
		const target = event.target as HTMLElement | null;
		// 输入框、菜单和弹层里的方向键归它们自己
		if (target !== document.body && !rowRef.current?.contains(target)) return;
		step(event.key === "ArrowRight" ? 1 : -1);
	});
	useEffect(() => {
		const listener = (event: KeyboardEvent) => onKeyDown(event);
		window.addEventListener("keydown", listener);
		return () => window.removeEventListener("keydown", listener);
	}, []);

	const touchRef = useRef<{ x: number; y: number } | null>(null);
	const onPointerUp = (event: PointerEvent) => {
		const start = touchRef.current;
		touchRef.current = null;
		if (!start) return;
		const dx = event.clientX - start.x;
		if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(event.clientY - start.y)) {
			step(dx < 0 ? 1 : -1);
		}
	};

	return (
		<section
			aria-label="最近的文章"
			className={styles.hero}
			onPointerDown={(event) => {
				touchRef.current =
					event.pointerType === "mouse" ? null : { x: event.clientX, y: event.clientY };
			}}
			onPointerUp={onPointerUp}
			onPointerCancel={() => {
				touchRef.current = null;
			}}
		>
			<div className={styles.stage}>
				<HeroText post={front} />
				<div ref={rowRef} className={styles.row}>
					{posts.map((post) => {
						const slot = current.indexOf(post.id);
						return (
							<button
								key={post.id}
								type="button"
								data-cover={post.id}
								data-slot={slot}
								aria-label={slot === 0 ? `读《${post.title}》` : post.title}
								className={styles.cover}
								onClick={() => (slot === 0 ? open(post) : pick(post.id))}
							>
								<span className={styles.picture}>
									<PostCover
										post={post}
										priority={slot === 0}
										width={slot === 0 ? FRONT_WIDTH : SMALL_WIDTH}
										widths={slot === 0 ? FRONT_WIDTHS : undefined}
									/>
								</span>
							</button>
						);
					})}
					<div ref={mirrorRef} aria-hidden="true" className={styles.mirror} />
				</div>
			</div>
		</section>
	);
}

/** 封面旁边的标题和摘要。换一篇时旧的先淡掉，新的再浮上来。 */
function HeroText({ post }: { post: Post }) {
	const [shown, setShown] = useState(post);
	const ref = useRef<HTMLDivElement>(null);
	const motion = useRef({
		value: 1,
		distance: 0,
		paint() {
			const { value, distance } = motion.current;
			if (!ref.current) return;
			ref.current.style.opacity = value === 1 ? "" : String(Math.min(1, Math.max(0, value)));
			ref.current.style.transform =
				value === 1 ? "" : `translateY(${((1 - value) * distance).toFixed(2)}px)`;
		},
	});

	useEffect(() => {
		const { current } = motion;
		return () => springStop(current);
	}, []);

	useEffect(() => {
		if (post === shown) return;
		if (post.id === shown.id) {
			setShown(post);
			return;
		}
		const { current } = motion;
		current.distance = -10;
		springTo(current, "value", 0, {
			stiffness: 1500,
			damping: 76,
			onDone: () => {
				setShown(post);
				current.distance = 18;
				springTo(current, "value", 1, { stiffness: 300, damping: 31 });
			},
		});
	}, [post, shown]);

	return (
		<div className={styles.text}>
			<div ref={ref} aria-live="polite">
				<p className="font-semibold text-[0.9375rem] text-primary">{heroKicker(shown)}</p>
				<h1 className={styles.title}>
					{titleParts(shown.title).map((part) => (
						<span key={part} className="inline-block max-w-full">
							{part}
						</span>
					))}
				</h1>
				{shown.excerpt && <p className={styles.excerpt}>{shown.excerpt}</p>}
				<div className="mt-4 flex items-center gap-3.5 text-[0.9375rem] text-muted-foreground min-[900px]:mt-6.5 min-[900px]:gap-4.5">
					<WaterButton asChild>
						<Link to="/blog/$slug" params={{ slug: shown.slug }}>
							读这篇
						</Link>
					</WaterButton>
					<span>
						{homeDate(shown.published_at)}，{shown.reading_minutes} 分钟
					</span>
				</div>
			</div>
		</div>
	);
}
