import { type SpringOptions, springSet, springStop, springTo } from "@shared/lib/spring";
import { filmPath, glintPath } from "./film-path";

/** 从薄水里鼓出来的几块内容。 */
export type DrawerName = "more" | "search" | "mine" | "messages";

const DRAWER_WIDTH: Record<Exclude<DrawerName, "search">, number> = {
	more: 320,
	mine: 250,
	messages: 392,
};
/** 滚过这么多，薄水漫下来。 */
const FLOOD_AFTER = 10;
/** 滚过这么多再往下滚，顶栏收起来；往回滚就出现。 */
const HIDE_AFTER = 220;
const SCROLL_NOISE = 4;
const MARGIN = 20;

const BULGE: SpringOptions = { stiffness: 250, damping: 25 };
const DRAIN: SpringOptions = { stiffness: 230, damping: 27 };

export interface BarElements {
	bar: HTMLElement;
	/** 放站名、导航和按钮的一行。 */
	row: HTMLElement;
	film: SVGSVGElement;
	surface: SVGPathElement;
	glints: SVGPathElement;
	drawer: HTMLElement;
	logo: HTMLElement;
	/** 搜索收着时占的地方，搜索框从这里往两边展开。 */
	slot: HTMLElement;
	search: HTMLElement;
	theme: HTMLElement;
}

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const mix = (from: number, to: number, t: number) => from + (to - from) * t;

/** 顶栏的动效：薄水漫下来和收走，搜索框展开，内容从水里鼓出来。 */
export function createBarMotion(elements: BarElements, onClosed: () => void) {
	const { bar, row, film, surface, glints, drawer, logo, slot, search, theme } = elements;
	const root = document.documentElement;
	const narrowQuery = window.matchMedia("(max-width: 899px)");
	let name: DrawerName | null = null;
	let anchor: HTMLElement | null = null;
	let shown = false;
	let narrow = false;
	let width = 0;
	let height = 0;
	/** 搜索框收着和展开时的左右边，相对这一行。 */
	let slim = { left: 0, right: 0 };
	let wide = { left: 0, right: 0 };
	/** 搜索框展开时要让开的：宽屏是导航，窄屏是这一行的全部。 */
	let covered: { element: HTMLElement; right: number }[] = [];
	let fit = { x: 0, width: 0, depth: 0 };
	let hidden = false;
	let flooded = false;
	let lastY = window.scrollY;
	let queued = false;
	let disposed = false;

	const request = () => {
		if (queued) return;
		queued = true;
		queueMicrotask(() => {
			queued = false;
			paint();
		});
	};
	const state = {
		/** 收起来几成。 */
		away: 0,
		/** 薄水漫下来几成。 */
		flood: 0,
		x: 0,
		width: 0,
		depth: 0,
		/** 搜索框展开几成。 */
		open: 0,
		/** 鼓出来的内容露出几成。 */
		content: 0,
		paint: request,
	};

	const paint = () => {
		if (disposed || width === 0) return;
		const { away, flood, open, content } = state;
		const depth = Math.max(0, state.depth);
		bar.style.transform = away ? `translateY(${(-(height + 26) * away).toFixed(1)}px)` : "";
		// 抽屉里的内容和薄水一起上下，收起时才不会从水里露出来
		const sink = `translateY(${((flood - 1) * (height + 22)).toFixed(1)}px)`;
		film.style.transform = sink;
		drawer.style.transform = sink;
		film.style.visibility = flood < 0.004 ? "hidden" : "visible";
		surface.setAttribute(
			"d",
			filmPath({
				width,
				height,
				narrow,
				bulge: { x: state.x, width: state.width, depth },
				full: fit.depth || 300,
			}),
		);
		glints.style.opacity = clamp(1 - depth / 60).toFixed(2);

		const left = mix(slim.left, wide.left, open);
		const right = mix(slim.right, wide.right, open);
		search.style.transform = `translateX(${(left - slim.left).toFixed(1)}px)`;
		search.style.width = `${Math.max(40, right - left).toFixed(1)}px`;
		search.style.setProperty("--field", clamp(open * 1.6).toFixed(2));
		search.style.setProperty("--input", clamp(open * 2.6 - 1.2).toFixed(2));
		search.style.setProperty("--word", clamp(1 - open * 5).toFixed(2));
		// 搜索框扫过的地方依次让开
		for (const item of covered) {
			let seen = 1;
			if (open >= 0.002) {
				seen = narrow ? clamp(1 - open * 3) : clamp((left - item.right) / 44 + 0.1);
			}
			item.element.style.opacity = seen === 1 ? "" : seen.toFixed(2);
			item.element.style.visibility = seen < 0.02 ? "hidden" : "";
		}

		if (!shown) return;
		if (!name && depth < 0.6) {
			shown = false;
			onClosed();
			return;
		}
		drawer.style.opacity = clamp(content).toFixed(2);
		drawer.style.clipPath = `inset(0 ${Math.max(0, fit.x + fit.width - state.x - state.width).toFixed(1)}px ${Math.max(0, fit.depth - depth).toFixed(1)}px ${Math.max(0, state.x - fit.x).toFixed(1)}px)`;
	};

	const place = () => {
		if (!name) return;
		let x = 0;
		let across = width;
		const edge = row.getBoundingClientRect().left;
		if (!narrow) {
			if (name === "search") {
				x = edge + wide.left;
				across = wide.right - wide.left;
			} else {
				across = DRAWER_WIDTH[name];
				const button = anchor?.getBoundingClientRect();
				const middle = button ? button.left + button.width / 2 : width / 2;
				const wanted =
					name === "more" ? middle - across / 2 : (button?.right ?? width) - across + 12;
				x = clamp(wanted, MARGIN, width - across - MARGIN);
			}
		}
		drawer.style.left = `${x.toFixed(1)}px`;
		drawer.style.width = `${across.toFixed(1)}px`;
		fit = { x, width: across, depth: drawer.offsetHeight };
	};

	const settleFlood = (instant = false) => {
		const to = flooded || name ? 1 : 0;
		if (instant) springSet(state, "flood", to);
		else {
			springTo(
				state,
				"flood",
				to,
				to ? { stiffness: 210, damping: 24 } : { stiffness: 200, damping: 30 },
			);
		}
	};

	const measure = () => {
		// 收起时有位移，量的是相对这一行的位置，不受影响
		const edge = row.getBoundingClientRect().left;
		const span = (element: HTMLElement) => {
			const bounds = element.getBoundingClientRect();
			return { left: bounds.left - edge, right: bounds.right - edge };
		};
		narrow = narrowQuery.matches;
		width = root.clientWidth;
		height = row.offsetHeight;
		slim = span(slot);
		wide = narrow
			? { left: 0, right: row.clientWidth }
			: { left: span(logo).right + 4, right: span(theme).left - 6 };
		covered = [...row.querySelectorAll<HTMLElement>("[data-yield]")]
			.filter(
				(element) =>
					element.offsetWidth > 0 && (narrow || element.dataset.yield !== "narrow"),
			)
			.map((element) => ({ element, right: span(element).right }));
		glints.setAttribute("d", glintPath(width, height));
		if (name) {
			place();
			springSet(state, "x", fit.x);
			springSet(state, "width", fit.width);
			springSet(state, "depth", fit.depth);
		}
		paint();
	};

	const onScroll = () => {
		const y = window.scrollY;
		if (Math.abs(y - lastY) > SCROLL_NOISE) {
			const next = y > HIDE_AFTER && y > lastY;
			if (next !== hidden && !name) {
				hidden = next;
				springTo(
					state,
					"away",
					hidden ? 1 : 0,
					hidden ? { stiffness: 260, damping: 32 } : { stiffness: 300, damping: 27 },
				);
			}
			lastY = y;
		}
		const next = y > FLOOD_AFTER;
		if (next !== flooded) {
			flooded = next;
			settleFlood();
		}
	};

	flooded = window.scrollY > FLOOD_AFTER;
	settleFlood(true);
	measure();
	window.addEventListener("scroll", onScroll, { passive: true });
	const resized = new ResizeObserver(measure);
	resized.observe(row);
	const refit = new ResizeObserver(() => {
		if (!name || drawer.offsetHeight === fit.depth) return;
		place();
		springTo(state, "depth", fit.depth, { stiffness: 240, damping: 28 });
	});
	refit.observe(drawer);

	return {
		/** 内容已经放进抽屉后再调用；`from` 是按下去的那个按钮。 */
		open(next: DrawerName, from: HTMLElement | null) {
			const was = name;
			name = next;
			anchor = from;
			shown = true;
			if (hidden) {
				hidden = false;
				springTo(state, "away", 0, { stiffness: 300, damping: 27 });
			}
			settleFlood();
			springTo(
				state,
				"open",
				next === "search" ? 1 : 0,
				next === "search"
					? { stiffness: 190, damping: 24 }
					: { stiffness: 210, damping: 29 },
			);
			place();
			if (!was && state.depth < 2) {
				springSet(state, "x", fit.x + (narrow ? 0 : fit.width * 0.2));
				springSet(state, "width", fit.width * (narrow ? 1 : 0.6));
			}
			springSet(state, "content", 0);
			springTo(state, "x", fit.x, BULGE);
			springTo(state, "width", fit.width, BULGE);
			springTo(state, "depth", fit.depth, { stiffness: 200, damping: 23 });
			springTo(state, "content", 1, { stiffness: 170, damping: 24, delay: 70 });
		},
		close() {
			if (!name) return;
			name = null;
			settleFlood();
			springTo(state, "open", 0, { stiffness: 210, damping: 29 });
			springTo(state, "content", 0, { stiffness: 520, damping: 44 });
			springTo(state, "depth", 0, DRAIN);
			if (!narrow) {
				springTo(state, "x", fit.x + fit.width * 0.16, DRAIN);
				springTo(state, "width", fit.width * 0.68, DRAIN);
			}
		},
		dispose() {
			disposed = true;
			springStop(state);
			resized.disconnect();
			refit.disconnect();
			window.removeEventListener("scroll", onScroll);
		},
	};
}

export type BarMotion = ReturnType<typeof createBarMotion>;
