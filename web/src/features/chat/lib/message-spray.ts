import { prefersReducedMotion } from "@shared/lib/spring";
import { createParticleLayer } from "./particles";

/** 水珠会飘出去这么远，像素。 */
const REACH = 130;
/** 取图片颜色时一格有多大，像素。 */
const CELL = 6;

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

/** 按屏幕坐标取内容的颜色，没有内容的地方为 null。`water` 是垫在内容后面的水形颜色。 */
function colorPicker(root: Element, water: string | null) {
	const paints = new Map<Element, () => string | null>();
	const paintOf = (element: Element) => {
		const style = getComputedStyle(element);
		const surface = surfaceOf(element, root) ?? water;
		const inked =
			element instanceof SVGElement ||
			[...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE);
		const ink = inked ? style.color : surface;
		return () => (Math.random() < 0.12 ? ink : (surface ?? ink));
	};
	const pictureOf = (image: HTMLImageElement | HTMLVideoElement) => {
		const box = image.getBoundingClientRect();
		const columns = Math.max(1, Math.round(box.width / CELL));
		const rows = Math.max(1, Math.round(box.height / CELL));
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
 * 把一条消息的内容碎成水珠，向上飘散。
 *
 * @remarks 只画动画，内容由调用方换掉。
 * @returns 内容不在屏幕上，或系统要求减少动态效果时为 false
 */
export function sprayMessage(body: HTMLElement): boolean {
	const box = body.getBoundingClientRect();
	if (document.hidden || !box.width || !box.height || prefersReducedMotion()) return false;
	const skin = body.closest("[data-chat-group]")?.querySelector("[data-chat-bubble-skin]");
	const colorAt = colorPicker(body, skin ? surfaceOf(skin, document.body) : null);
	const drops: { x: number; y: number; color: string }[] = [];
	const amount = Math.min(260, Math.max(40, Math.round((box.width * box.height) / 60)));
	for (let index = 0; index < amount; index++) {
		const x = box.left + Math.random() * box.width;
		const y = box.top + Math.random() * box.height;
		const color = colorAt(x, y);
		if (color) drops.push({ x, y, color });
	}
	if (drops.length === 0) return false;
	const { field, left, top } = createParticleLayer(box, REACH);
	for (const { x, y, color } of drops) {
		field.emit({
			x: x - left,
			y: y - top,
			vx: (Math.random() - 0.35) * 60,
			vy: -30 - Math.random() * 90,
			ax: 40,
			ay: -60,
			size: 2 * (1.4 + Math.random() ** 3 * 7),
			delay: ((x - box.left) / box.width) * 0.32,
			life: 0.55 + Math.random() * 0.55,
			color,
		});
	}
	return true;
}
