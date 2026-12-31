import { prefersReducedMotion } from "@shared/lib/spring";

/** 离得再远也只滑最后这么多屏，前面的直接跳过。 */
const VISIBLE_SCREENS = 0.9;
const DURATION = 360;
/** 自己动手滚的几种方式。 */
const TAKEOVER = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

const easeOut = (t: number) => 1 - (1 - t) ** 3;

function pageTop(element: HTMLElement) {
	let top = 0;
	let node: HTMLElement | null = element;
	while (node) {
		top += node.offsetTop;
		node = node.offsetParent as HTMLElement | null;
	}
	return top;
}

/** 元素在滚动内容里的高度，不受弹簧位移和滚动位置影响。 */
export const layoutTop = (element: HTMLElement, viewport: HTMLElement) =>
	pageTop(element) - pageTop(viewport);

/**
 * 滑到 `target()` 给出的位置。
 *
 * 目标每帧重新算，途中图片撑高内容也会停在对的地方；浏览器自带的平滑滚动遇到改 `scrollTop` 就会停在半路。
 *
 * @param onEnd - 到位或被打断后调用一次
 * @returns 停在当前位置
 */
export function glideTo(viewport: HTMLElement, target: () => number, onEnd: () => void) {
	const goal = () =>
		Math.min(Math.max(0, viewport.scrollHeight - viewport.clientHeight), Math.max(0, target()));
	const reach = viewport.clientHeight * VISIBLE_SCREENS;
	const from = Math.max(-reach, Math.min(reach, goal() - viewport.scrollTop));
	const still = prefersReducedMotion() || viewport.closest('[data-motion="reduce"]') !== null;
	if (still || document.hidden || Math.abs(from) < 1) {
		viewport.scrollTop = goal();
		onEnd();
		return () => {};
	}
	// 滚动条的滑块在视口旁边，听外面一层才收得到
	const area = viewport.parentElement ?? viewport;
	let frame = 0;
	let start = 0;
	const stop = () => {
		if (!frame) return;
		cancelAnimationFrame(frame);
		frame = 0;
		for (const type of TAKEOVER) area.removeEventListener(type, stop, { capture: true });
		onEnd();
	};
	const step = (now: number) => {
		start ||= now;
		const progress = Math.min(1, (now - start) / DURATION);
		viewport.scrollTop = goal() - from * (1 - easeOut(progress));
		if (progress < 1) frame = requestAnimationFrame(step);
		else stop();
	};
	// 自己动手滚就让开
	for (const type of TAKEOVER) {
		area.addEventListener(type, stop, { capture: true, passive: true });
	}
	viewport.scrollTop = goal() - from;
	frame = requestAnimationFrame(step);
	return stop;
}
