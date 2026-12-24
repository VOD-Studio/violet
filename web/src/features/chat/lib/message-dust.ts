import { createParticleField } from "./particles";

/** 内容自左向右被擦掉用时，毫秒。 */
const WIPE_MS = 380;
/** 一条消息最多碎成这么多粒，大图用更大的颗粒。 */
const MAX_GRAINS = 1400;
/** 尘埃往上飘的余量；下方只留很少，免得撑高消息列表。 */
const RISE = 56;
const DROP = 12;

const TRANSPARENT = /^(transparent|rgba\(.*,\s*0\)|.*\/\s*0\))$/;

/** 缩小到网格大小的图片像素；外站图片不许读取时为 null。 */
function pixelsOf(image: HTMLImageElement | HTMLVideoElement, columns: number, rows: number) {
	const canvas = document.createElement("canvas");
	canvas.width = columns;
	canvas.height = rows;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) return null;
	try {
		context.drawImage(image, 0, 0, columns, rows);
		return context.getImageData(0, 0, columns, rows).data;
	} catch {
		return null;
	}
}

/** 元素上能看到的底色，自己透明时取外层的；渐变取第一个颜色。 */
function surfaceOf(element: Element, root: Element): string | null {
	for (let node: Element | null = element; node && node !== root; node = node.parentElement) {
		const style = getComputedStyle(node);
		if (!TRANSPARENT.test(style.backgroundColor)) return style.backgroundColor;
		const gradient = /(?:rgb|oklch|oklab|color)[^)]*\)/.exec(style.backgroundImage);
		if (gradient) return gradient[0];
	}
	return null;
}

/** 按屏幕坐标取内容的颜色，没有内容的地方为 null。 */
function colorPicker(root: Element, cell: number) {
	const paints = new Map<Element, () => string | null>();
	const paintOf = (element: Element) => {
		const style = getComputedStyle(element);
		const surface = surfaceOf(element, root);
		const inked =
			element instanceof SVGElement ||
			[...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE);
		const ink = inked ? style.color : surface;
		return () => (Math.random() < 0.4 ? ink : (surface ?? ink));
	};
	const pictureOf = (image: HTMLImageElement | HTMLVideoElement) => {
		const box = image.getBoundingClientRect();
		const columns = Math.max(1, Math.round(box.width / cell));
		const rows = Math.max(1, Math.round(box.height / cell));
		const pixels = pixelsOf(image, columns, rows);
		const fallback = surfaceOf(image, root) ?? getComputedStyle(image).color;
		return (x: number, y: number) => {
			if (!pixels) return fallback;
			const column = Math.min(
				columns - 1,
				Math.floor(((x - box.left) / box.width) * columns),
			);
			const row = Math.min(rows - 1, Math.floor(((y - box.top) / box.height) * rows));
			const at = (row * columns + column) * 4;
			const [red, green, blue, alpha] = pixels.subarray(at, at + 4);
			return alpha > 40 ? `rgb(${red} ${green} ${blue})` : null;
		};
	};
	const pictures = new Map<Element, (x: number, y: number) => string | null>();
	return (x: number, y: number) => {
		const hit = document.elementFromPoint(x, y);
		if (!hit || hit === root || !root.contains(hit)) return null;
		if (hit instanceof HTMLImageElement || hit instanceof HTMLVideoElement) {
			let picture = pictures.get(hit);
			if (!picture) {
				picture = pictureOf(hit);
				pictures.set(hit, picture);
			}
			return picture(x, y);
		}
		let paint = paints.get(hit);
		if (!paint) {
			paint = paintOf(hit);
			paints.set(hit, paint);
		}
		return paint();
	};
}

/**
 * 把一条消息的内容自左向右碎成尘埃。
 *
 * @param article - 整条消息，尘埃画在它里面，跟着列表滚动
 * @param body - 要碎掉的内容
 * @param onWiped - 内容擦完时调用，此时尘埃还会再飘一会儿
 * @returns 提前结束用的清理函数；内容不在屏幕上，或系统要求减少动态效果时为 null
 */
export function dissolveMessage(
	article: HTMLElement,
	body: HTMLElement,
	onWiped: () => void,
): (() => void) | null {
	const frame = article.getBoundingClientRect();
	const box = body.getBoundingClientRect();
	if (
		document.hidden ||
		!box.width ||
		!box.height ||
		window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
	) {
		return null;
	}
	const cell = Math.max(4, Math.sqrt((box.width * box.height) / MAX_GRAINS));
	const colorAt = colorPicker(body, cell);
	const grains: { x: number; y: number; color: string }[] = [];
	for (let top = box.top; top < box.bottom; top += cell) {
		for (let left = box.left; left < box.right; left += cell) {
			const x = left + Math.random() * cell;
			const y = top + Math.random() * cell;
			const color = colorAt(x, y);
			if (color) grains.push({ x, y, color });
		}
	}
	if (grains.length === 0) return null;

	// 外层裁掉超出的部分：列表收拢后画布比消息高，不能把列表撑出一截
	const layer = document.createElement("div");
	layer.setAttribute("aria-hidden", "true");
	Object.assign(layer.style, {
		position: "absolute",
		inset: `${-RISE}px 0 ${-DROP}px`,
		overflow: "hidden",
		pointerEvents: "none",
		zIndex: "1",
	});
	const canvas = document.createElement("canvas");
	Object.assign(canvas.style, {
		display: "block",
		width: "100%",
		height: `${frame.height + RISE + DROP}px`,
	});
	layer.append(canvas);
	article.append(layer);
	const field = createParticleField(canvas, () => layer.remove());
	for (const { x, y, color } of grains) {
		field.emit({
			x: x - frame.left,
			y: y - frame.top + RISE,
			vx: -8 + Math.random() * 56,
			vy: 6 - Math.random() * 62,
			size: Math.min(6, cell * (0.45 + Math.random() * 0.35)),
			life: 0.45 + Math.random() * 0.5,
			delay: (((x - box.left) / box.width) * WIPE_MS) / 1000,
			hiddenUntilMoving: true,
			color,
		});
	}

	Object.assign(body.style, {
		pointerEvents: "none",
		maskImage: "linear-gradient(to right, transparent 45%, black 54%)",
		maskSize: "222% 100%",
		maskRepeat: "no-repeat",
	});
	const wipe = body.animate([{ maskPosition: "100% 0" }, { maskPosition: "0 0" }], {
		duration: WIPE_MS,
		fill: "forwards",
	});
	const timer = window.setTimeout(onWiped, WIPE_MS);
	return () => {
		window.clearTimeout(timer);
		wipe.cancel();
		for (const name of ["pointer-events", "mask-image", "mask-size", "mask-repeat"]) {
			body.style.removeProperty(name);
		}
	};
}
