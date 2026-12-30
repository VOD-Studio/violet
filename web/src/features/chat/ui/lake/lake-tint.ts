/**
 * 自己的气泡按所在的屏幕高度取色：靠上偏青，靠下偏蓝，滚动时颜色跟着位置变。
 *
 * 每个滚动区共用一份监听，只更新看得见的气泡。
 */

/** 滚动区的标记，没有它时气泡在自身高度内渐变。 */
export const LAKE_TINT_ROOT = "data-lake-tint-root";
/** 颜色按这个高度取整，肉眼看不出差别，又能少画几次。 */
const STEP = 3;

interface Tint {
	add: (element: HTMLElement) => () => void;
	refresh: () => void;
}

const tints = new WeakMap<Element, Tint>();

function createTint(root: HTMLElement): Tint {
	const all = new Set<HTMLElement>();
	const visible = new Set<HTMLElement>();
	const painted = new WeakMap<HTMLElement, string>();
	let frame = 0;
	const paint = () => {
		frame = 0;
		const top = root.getBoundingClientRect().top;
		const height = root.clientHeight;
		// 先读完再写，避免逐个触发重排
		const next = [...visible].map(
			(element) =>
				[
					element,
					Math.round((element.getBoundingClientRect().top - top) / STEP) * STEP,
				] as const,
		);
		for (const [element, offset] of next) {
			const key = `${offset}/${height}`;
			if (painted.get(element) === key) continue;
			painted.set(element, key);
			element.style.setProperty("--lake-tint-height", `${height}px`);
			element.style.setProperty("--lake-tint-offset", `${-offset}px`);
		}
	};
	const schedule = () => {
		frame ||= requestAnimationFrame(paint);
	};
	const intersection = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				const element = entry.target as HTMLElement;
				if (entry.isIntersecting) visible.add(element);
				else visible.delete(element);
			}
			paint();
		},
		{ root, rootMargin: "240px 0px" },
	);
	const resize = new ResizeObserver(schedule);
	return {
		refresh: schedule,
		add(element) {
			if (all.size === 0) {
				root.addEventListener("scroll", schedule, { passive: true });
				resize.observe(root);
			}
			all.add(element);
			intersection.observe(element);
			// 内容变高会把别的气泡推走，此时没有滚动事件
			resize.observe(element);
			return () => {
				all.delete(element);
				visible.delete(element);
				intersection.unobserve(element);
				resize.unobserve(element);
				if (all.size > 0) return;
				cancelAnimationFrame(frame);
				frame = 0;
				root.removeEventListener("scroll", schedule);
				resize.disconnect();
			};
		},
	};
}

/** 让元素的底色跟着屏幕位置变，返回清理函数。用作 ref 回调。 */
export function lakeTintRef(element: HTMLElement | null): (() => void) | undefined {
	const root = element?.closest<HTMLElement>(`[${LAKE_TINT_ROOT}]`);
	if (!element || !root || typeof IntersectionObserver === "undefined") return;
	let tint = tints.get(root);
	if (!tint) {
		tint = createTint(root);
		tints.set(root, tint);
	}
	return tint.add(element);
}

/** 气泡不靠滚动换了位置（弹簧停下）后重新取色。 */
export function refreshLakeTint(root: Element) {
	tints.get(root)?.refresh();
}
