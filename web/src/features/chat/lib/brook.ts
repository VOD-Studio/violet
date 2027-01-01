import {
	prefersReducedMotion,
	type SpringOptions,
	springSet,
	springStop,
	springTo,
} from "@shared/lib/spring";
import type { BrookKind } from "./bot-process";

/** 怎样结束：做完一道光扫到底，没做成水面断开，停下水当场定住，过期退回头像脚下，没了来源整条落下去。 */
export type BrookEnd = "done" | "fail" | "stop" | "late" | "dry";

export interface Brook {
	/** 换一种动法。 */
	turn: (kind: BrookKind) => void;
	/** 又找到一条来源，水面溅一下。 */
	splash: () => void;
	/** 水平下来，然后自己清掉；再次开始要重新建。 */
	end: (why: BrookEnd) => void;
	dispose: () => void;
}

export interface BrookOptions {
	/** 空的定位容器，左上角对齐头像，36 见方。 */
	host: HTMLElement;
	/** 头像所在的元素，只轻轻上下浮，图片本身不动。 */
	avatar: HTMLElement;
	/** 那一行里的文字区，光从 `[data-brook-text]` 上走过。 */
	line: HTMLElement;
	/** 正在写的气泡，没有时返回 null。 */
	bubble: () => HTMLElement | null;
	kind: BrookKind;
}

/** 一条细光：沿途的点和每一点的半宽。 */
type Streak = [x: number, y: number, width: number][];
type Weights = Record<BrookKind, number> & { paint: () => void };
type Glow = readonly [x: number, y: number, rx: number, ry: number, opacity: number];

const SVG = "http://www.w3.org/2000/svg";
/** 水面静下来时的高度，从头像上沿算起。 */
const SURFACE = 37.5;
const AVATAR = 36;
/** 没了来源时整条落下去多少。 */
const SINK = 9;
/** 倒影切成几条，每条多高。 */
const SLICES = 7;
const SLICE = 2;
/** 隔这么久重新量一次文字的位置，秒。 */
const MEASURE_EVERY = 0.5;
/** 画一次超过这么久就降到每秒 30 次，毫秒。 */
const SLOW_MS = 3;
/** 减少动态效果时各停在哪一刻。 */
const STILL: Record<BrookKind, number> = {
	think: 1.1,
	find: 1.05,
	read: 1.1,
	work: 0.25,
	write: 0.5,
	wait: 0,
};
const KINDS = Object.keys(STILL) as BrookKind[];

const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const smooth = (value: number) => {
	const t = clamp(value);
	return t * t * (3 - 2 * t);
};
const mix = (from: number, to: number, part: number) => from + (to - from) * part;
/** 先起后落的一段。 */
const hump = (part: number, rise = 0.25, fall = 0.4) =>
	smooth(part / rise) * smooth((1 - part) / fall);
const round = (value: number) => Math.round(value * 100) / 100;

/** 沿着一串点按宽度往两边撑开，两头收尖。 */
function taper(points: Streak, scale: number): string {
	if (points.length < 2) return "";
	let there = "";
	let back = "";
	points.forEach(([x, y, width], index) => {
		const before = points[Math.max(0, index - 1)];
		const after = points[Math.min(points.length - 1, index + 1)];
		const dx = after[0] - before[0];
		const dy = after[1] - before[1];
		const length = Math.hypot(dx, dy) || 1;
		const nx = (-dy / length) * width * scale;
		const ny = (dx / length) * width * scale;
		there += `${index ? "L" : "M"}${round(x + nx)} ${round(y + ny)}`;
		back = `L${round(x - nx)} ${round(y - ny)}${back}`;
	});
	return `${there}${back}Z`;
}

function streak(x: number, y: number, length: number, width: number): Streak {
	const count = Math.max(4, Math.ceil(length / 2.6));
	return Array.from({ length: count + 1 }, (_, index) => {
		const part = index / count;
		return [x + length * part, y, width * Math.sin(Math.PI * part) ** 1.2];
	});
}

type Point = readonly [number, number];
function bezier(a: Point, b: Point, c: Point, d: Point, part: number): [number, number] {
	const rest = 1 - part;
	const at = (i: 0 | 1) =>
		rest ** 3 * a[i] +
		3 * rest * rest * part * b[i] +
		3 * rest * part * part * c[i] +
		part ** 3 * d[i];
	return [at(0), at(1)];
}

/** 头像里最显眼的暖色的色相；没有图、图在别的站点、颜色偏冷偏灰时为 null。 */
function warmHue(image: Element | null): number | null {
	if (!(image instanceof HTMLImageElement) || !image.complete || !image.naturalWidth) return null;
	try {
		const canvas = document.createElement("canvas");
		canvas.width = 12;
		canvas.height = 12;
		const context = canvas.getContext("2d");
		if (!context) return null;
		context.drawImage(image, 0, 0, 12, 12);
		const { data } = context.getImageData(0, 0, 12, 12);
		let [red, green, blue, total] = [0, 0, 0, 0];
		for (let i = 0; i < data.length; i += 4) {
			const high = Math.max(data[i], data[i + 1], data[i + 2]);
			const low = Math.min(data[i], data[i + 1], data[i + 2]);
			const weight = ((high - low) * data[i + 3]) / 255;
			red += data[i] * weight;
			green += data[i + 1] * weight;
			blue += data[i + 2] * weight;
			total += weight;
		}
		if (total < 144 * 20 || red <= blue) return null;
		const high = Math.max(red, green, blue);
		const range = high - Math.min(red, green, blue);
		if (range / total < 12) return null;
		const sector = high === red ? (green - blue) / range : 2 + (blue - red) / range;
		return Math.round((sector * 60 + 360) % 360);
	} catch {
		// 图在别的站点上，读不到颜色
		return null;
	}
}

let sequence = 0;

function buildSvg() {
	const id = `brook-${sequence++}`;
	const svg = document.createElementNS(SVG, "svg");
	svg.setAttribute("viewBox", "-24 -20 500 80");
	svg.setAttribute("class", "chat-brook-water");
	const add = (parent: Element, name: string, attributes: Record<string, string>) => {
		const element = document.createElementNS(SVG, name);
		for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
		parent.append(element);
		return element;
	};
	const defs = add(svg, "defs", {});
	for (const tone of ["light", "core"]) {
		const gradient = add(defs, "radialGradient", {
			id: `${id}-${tone}`,
			class: `chat-brook-${tone}`,
		});
		for (const [offset, opacity] of [
			["0", ".95"],
			[".45", ".4"],
			["1", "0"],
		]) {
			add(gradient, "stop", { offset, "stop-opacity": opacity });
		}
	}
	const deep = add(defs, "linearGradient", {
		id: `${id}-deep`,
		class: "chat-brook-deep",
		x1: "0",
		y1: "0",
		x2: "0",
		y2: "1",
	});
	add(deep, "stop", { offset: "0", "stop-opacity": ".5" });
	add(deep, "stop", { offset: "1", "stop-opacity": "0" });
	// 断口发红，离开断口就是水本来的颜色
	const crack = add(defs, "linearGradient", {
		id: `${id}-crack`,
		gradientUnits: "userSpaceOnUse",
		x1: "-10",
		y1: "0",
		x2: "200",
		y2: "0",
	});
	for (const offset of ["0", ".22", ".42", ".66", "1"]) {
		add(crack, "stop", {
			offset,
			class: offset === ".42" ? "chat-brook-crack" : "chat-brook-whole",
		});
	}
	return {
		svg,
		body: add(svg, "path", { fill: `url(#${id}-deep)` }),
		glows: ["light", "light", "core", "core", "light"].map((tone) =>
			add(svg, "ellipse", { fill: `url(#${id}-${tone})`, opacity: "0" }),
		),
		lines: ["surface", "core", "light", "core"].map((tone) =>
			add(svg, "path", { class: `chat-brook-${tone}` }),
		),
		edge: add(svg, "path", { class: "chat-brook-edge" }),
		crack,
	};
}

interface Mirror {
	element: HTMLElement;
	slices: { slice: HTMLElement; copy: HTMLElement }[];
	/** 映的东西多高。 */
	height: number;
	/** 每条隔多远。 */
	step: number;
}

/** 一样东西的倒影：翻过来切成几条，每条各自左右晃。 */
function buildMirror(picture: Element | null, height: number, count: number, step: number): Mirror {
	const element = document.createElement("span");
	element.className = "chat-brook-mirror";
	const slices = !picture
		? []
		: Array.from({ length: count }, (_, index) => {
				const slice = document.createElement("span");
				slice.style.top = `${index * step}px`;
				const copy = picture.cloneNode(true) as HTMLElement;
				if (copy instanceof HTMLImageElement) copy.alt = "";
				delete copy.dataset.lit;
				slice.append(copy);
				element.append(slice);
				return { slice, copy };
			});
	return { element, slices, height, step };
}

/** 那一行里一段文字的位置，从头像左边算起。 */
interface Words {
	element: HTMLElement;
	x: number;
	width: number;
}

/**
 * 灵伴做事时脚下那一小片水。
 *
 * 所有东西都从一条水面线上长出来：头像的浮沉、倒影、光和水花都看它，换一件事做时水慢慢变样。
 *
 * @remarks 只改自己的 SVG、倒影和头像的 `translate`，不触发布局；离开屏幕时停画，
 * 系统要求减少动态效果时只画静止的一帧。
 */
export function createBrook({ host, avatar, line, bubble, kind: initial }: BrookOptions): Brook {
	const still = prefersReducedMotion();
	const { svg, body, glows, lines, edge, crack } = buildSvg();
	const mirror = buildMirror(
		avatar.querySelector("[data-chat-avatar-image]"),
		AVATAR,
		SLICES,
		SLICE,
	);
	host.append(mirror.element, svg);
	const hue = warmHue(avatar.querySelector("[data-chat-avatar-image]"));
	if (hue !== null) host.style.setProperty("--brook-hue", String(hue));
	host.toggleAttribute("data-tinted", hue !== null);

	let kind = initial;
	let time = 0;
	let measured = Number.NEGATIVE_INFINITY;
	let frame = 0;
	let last = 0;
	let cost = 0;
	let visible = true;
	let ending: BrookEnd | null = null;
	let endedAt = 0;
	let gone = false;
	let words: Words[] = [];
	/** 文字区从哪里到哪里。 */
	let row = { x: 46, width: 80 };
	let brim: { x: number; y: number; width: number } | null = null;
	const splashes: { x: number; at: number }[] = [];
	const weights: Weights = {
		think: 0,
		find: 0,
		read: 0,
		work: 0,
		write: 0,
		wait: 0,
		paint: () => {},
	};
	weights[initial] = 1;
	/** 映在水里的缩略图和那几个字。 */
	let thumb: { element: Element; mirror: Mirror; x: number } | null = null;
	let caption: { text: string; width: number; x: number; mirror: Mirror } | null = null;
	/** 整片水的出没、水有多宽、时间走多快、断开多少、落下去多少。 */
	const state = {
		alpha: still ? 1 : 0,
		reach: 200,
		pace: 1,
		broken: 0,
		sunk: 0,
		paint: () => {},
	};
	const spring = (
		key: "alpha" | "reach" | "pace" | "broken" | "sunk",
		to: number,
		options: SpringOptions,
	) => springTo(state, key, to, options);

	const measure = () => {
		measured = time;
		// 做完时那一行已经换掉，沿用最后一次的位置
		if (!line.isConnected || ending) return;
		const origin = host.getBoundingClientRect();
		// 后面又来了一条时，头像跟着移到下面去了
		const moved = Math.abs(avatar.getBoundingClientRect().top - origin.top) > AVATAR;
		host.style.visibility = moved ? "hidden" : "";
		const area = line.getBoundingClientRect();
		words = [...line.querySelectorAll<HTMLElement>("[data-brook-text]")].map((element) => {
			const box = element.getBoundingClientRect();
			return { element, x: box.left - origin.left, width: box.width };
		});
		const right = Math.max(area.left - origin.left + 20, ...words.map((w) => w.x + w.width));
		row = { x: area.left - origin.left, width: right - (area.left - origin.left) };
		const reach = clamp(area.right - origin.left, 120, 352);
		if (still) springSet(state, "reach", reach);
		else if (Math.abs(reach - state.reach) > 1)
			spring("reach", reach, { stiffness: 60, damping: 16 });
		reflect(origin.left);
		const box = weights.write > 0.02 ? bubble()?.getBoundingClientRect() : undefined;
		brim = box
			? { x: box.left - origin.left, y: box.bottom - origin.top, width: box.width }
			: null;
	};

	/** 看东西和等人点头时，缩略图和那几个字也映在水里。 */
	const reflect = (left: number) => {
		const picture = line.querySelector<HTMLElement>("[data-brook-thumb]");
		if (picture !== thumb?.element) {
			thumb?.mirror.element.remove();
			thumb = null;
		}
		if (picture) {
			const box = picture.getBoundingClientRect();
			thumb ??= {
				element: picture,
				x: 0,
				mirror: buildMirror(picture, box.height, 6, SLICE),
			};
			thumb.x = box.left - left;
			thumb.mirror.element.style.cssText = `left:${round(thumb.x)}px;width:${round(box.width)}px`;
			if (!thumb.mirror.element.isConnected) host.append(thumb.mirror.element);
		}
		const word = weights.read > 0.03 || weights.wait > 0.03 || kind === "read" || kind === "wait";
		const shown = word ? (words[1] ?? words[0]) : undefined;
		const text = shown?.element.textContent ?? "";
		const width = clamp(shown?.width ?? 0, 20, 300);
		if (!text || !caption || caption.text !== text || Math.abs(caption.width - width) > 2) {
			caption?.mirror.element.remove();
			caption = null;
			if (!shown || !text) return;
			caption = { text, width, x: 0, mirror: buildMirror(shown.element, 24, 6, 2.1) };
			caption.mirror.element.classList.add("chat-brook-caption");
			host.append(caption.mirror.element);
		}
		if (!shown) return;
		caption.x = shown.x;
		caption.mirror.element.style.left = `${round(shown.x)}px`;
		caption.mirror.element.style.width = `${round(width)}px`;
	};

	/** 找东西的灯贴着水面来回扫：在哪里、朝哪边、多快。 */
	const lamp = (): [number, number, number] => {
		const turn = ((time / 3.3) % 1) * 2 * Math.PI;
		const sway = Math.sin(turn);
		const part = 0.5 - 0.5 * Math.cos(turn);
		return [44 + Math.max(40, state.reach - 66) * part, sway >= 0 ? 1 : -1, Math.abs(sway)];
	};
	/** 看东西时的光一停一停地读过去：在哪里、停了多久。 */
	const spot = (): [number, number] => {
		const stops = 6;
		const each = 0.46;
		const index = Math.floor(time / each) % stops;
		const part = (time / each) % 1;
		const from =
			thumb?.x ?? ((words[1]?.width ?? 0) > 20 ? words[1].x : (words[0]?.x ?? row.x));
		const at = (stop: number) => mix(from + 14, row.x + row.width - 12, stop / (stops - 1));
		return [
			mix(at((index + stops - 1) % stops), at(index), smooth(part / (index ? 0.34 : 0.5))),
			part * each,
		];
	};
	let lampNow = lamp();
	let spotNow = spot();

	/** 水面在 `x` 处比静水低多少。 */
	const height = (x: number) => {
		const { reach } = state;
		const fade = clamp(Math.min((x + 11) / 20, (reach - x) / 44));
		let y = 0;
		if (weights.think > 0.01) {
			y +=
				weights.think *
				(3 * Math.sin(x * 0.026 - time * 1.25) + 1.3 * Math.sin(x * 0.011 + time * 0.7));
		}
		if (weights.find > 0.01) {
			const [at, way, speed] = lampNow;
			const behind = (at - x) * way;
			const wake =
				behind > 0 ? 1.7 * speed * Math.sin(behind * 0.24) * Math.exp(-behind / 34) : 0;
			y += weights.find * (-2.2 * Math.exp(-(((x - at) / 12) ** 2)) + wake);
		}
		if (weights.read > 0.01) {
			const [at, rest] = spotNow;
			const far = Math.abs(x - at);
			y +=
				weights.read *
				1.7 *
				Math.cos(far * 0.4 - rest * 16) *
				Math.exp(-far / 13 - rest * 4.2);
		}
		if (weights.work > 0.01) {
			const beat = (time / 0.85) % 1;
			const far = Math.abs(x - 18) - beat * 120;
			y +=
				weights.work *
				3.2 *
				Math.sin(far * 0.3) *
				Math.exp(-((far / 14) ** 2)) *
				(1 - beat) *
				smooth(beat / 0.16);
		}
		if (weights.write > 0.01) {
			y +=
				weights.write *
				1.7 *
				Math.sin(x * 0.07 + time * 6.4) *
				clamp(1.15 - x / (reach + 40));
		}
		for (const splash of splashes) {
			const age = time - splash.at;
			if (age > 1.7) continue;
			const far = Math.abs(x - splash.x) - age * 105;
			y += 3.6 * Math.sin(far * 0.33 + 1.5) * Math.exp(-((far / 12) ** 2) - age * 2.4);
		}
		if (state.broken) {
			const gap = 18 + (reach - 18) * 0.42;
			const far = Math.abs(x - gap);
			const left = x < gap;
			const age = time - endedAt;
			y +=
				state.broken *
				(5.2 * Math.exp(-((far / 22) ** 1.6)) -
					2.6 * Math.exp(-(((far - 38) / 17) ** 2)) * (left ? 1 : 0.75) +
					2.1 *
						Math.sin(far * 0.15 - age * 6 + (left ? 0 : 0.9)) *
						Math.exp(-far / 70) *
						(0.35 + 0.65 * Math.exp(-age * 1.5)));
		}
		return y * fade * clamp(state.alpha) + state.sunk * SINK;
	};
	/** 贴着水面的一段光。 */
	const along = (from: number, to: number, width: number, lift = 0): Streak => {
		const count = Math.max(4, Math.ceil((to - from) / 3));
		return Array.from({ length: count + 1 }, (_, index) => {
			const part = index / count;
			const x = from + (to - from) * part;
			return [x, SURFACE + lift + height(x), width * Math.sin(Math.PI * part) ** 0.9];
		});
	};

	const put = (index: number, streaks: Streak[], scale: number, opacity: number) => {
		lines[index].setAttribute("d", streaks.map((points) => taper(points, scale)).join(""));
		lines[index].setAttribute("opacity", String(round(opacity * clamp(state.alpha))));
	};
	const shine = (index: number, [x, y, rx, ry, opacity]: Glow) => {
		const glow = glows[index];
		glow.setAttribute("opacity", String(round(Math.max(0, opacity) * clamp(state.alpha))));
		if (opacity <= 0.01) return;
		glow.setAttribute("cx", String(round(x)));
		glow.setAttribute("cy", String(round(y)));
		glow.setAttribute("rx", String(round(rx)));
		glow.setAttribute("ry", String(round(ry)));
	};

	/** 光走到哪，那几个字亮一下；不给位置时全部恢复。 */
	const light = (x?: number, strength = 1) => {
		const on = x !== undefined;
		shine(4, [
			on ? clamp(x, row.x, row.x + row.width) : 0,
			18,
			52,
			15,
			on
				? 0.5 *
					strength *
					smooth((x - row.x + 34) / 50) *
					smooth((row.x + row.width + 34 - x) / 50)
				: 0,
		]);
		for (const { element, x: from, width } of words) {
			const at = on ? x - from : Number.NaN;
			if (at > -40 && at < width + 40) {
				element.style.setProperty("--brook-at", `${round(at)}px`);
				element.dataset.lit = "";
			} else if (element.dataset.lit !== undefined) {
				delete element.dataset.lit;
				element.style.removeProperty("--brook-at");
			}
		}
	};

	/** 写的时候水被吸过来，从头像上方涌进气泡。 */
	const pour = (): Streak[] => {
		const start = Math.min(state.reach - 20, 210);
		const turn = 0.52;
		const at = (part: number, lane: number): [number, number] => {
			if (part < turn) {
				const x = mix(start, 62, part / turn);
				return [x, SURFACE + height(x) - 0.5 + lane * 0.8 * smooth((x - 62) / 60)];
			}
			return bezier(
				[62, SURFACE],
				[44 - lane * 0.9, SURFACE + 1 + lane * 0.4],
				[43 + lane * 0.9, 18],
				[51 + lane * 2.2, -4],
				(part - turn) / (1 - turn),
			);
		};
		return Array.from({ length: 7 }, (_, index) => {
			const from = ((time / 1.5 + index / 7) % 1) * 1.2 - 0.2;
			const points: Streak = [];
			for (let step = 0; step <= 14; step++) {
				const part = from + (0.2 * step) / 14;
				if (part < 0 || part > 1) continue;
				points.push([
					...at(part, ((index * 5) % 7) - 3),
					(0.8 + 0.45 * (index % 2)) *
						weights.write *
						Math.sin((Math.PI * step) / 14) ** 0.8,
				]);
			}
			return points;
		}).filter((points) => points.length > 3);
	};

	/** 写的时候，气泡的下沿也跟着起伏。 */
	const drawBrim = () => {
		const strength = clamp(state.alpha) * weights.write;
		if (strength < 0.02 || !brim) {
			edge.setAttribute("d", "");
			return;
		}
		const from = brim.x + 10;
		const to = brim.x + Math.max(60, brim.width - 18);
		const y = brim.y - 0.6;
		const count = Math.ceil((to - from) / 7);
		const points = Array.from({ length: count + 1 }, (_, index) => {
			const part = index / count;
			const x = from + (to - from) * part;
			const fade = Math.min(1, part * 6, (1 - part) * 4);
			const wave =
				(0.5 + 0.5 * Math.sin((x - from) * 0.062 - time * 4.6)) *
				(0.55 + 0.45 * Math.sin((x - from) * 0.021 - time * 1.7));
			return `${round(x)} ${round(y + strength * fade * 3.8 * wave)}`;
		});
		edge.setAttribute(
			"d",
			`M${round(from)} ${round(y - 1)}L${points.join("L")}L${round(to)} ${round(y - 1)}Z`,
		);
	};

	/** 倒影每一条怎么晃、拉多长。`x` 是映的东西的中间。 */
	const drawMirror = (
		{ element, slices, height: tall, step }: Mirror,
		x: number,
		opacity: number,
		stretch: number,
	) => {
		const center = height(x);
		element.style.transform = `translateY(${round(SURFACE + center + 0.5)}px)`;
		element.style.opacity = String(round(clamp(state.alpha) * clamp(opacity)));
		slices.forEach(({ slice, copy }, index) => {
			const depth = (index + 1) / SLICES;
			const beat = Math.exp(-((time / 0.85) % 1) * 2.4);
			const sway =
				weights.think * Math.sin(time * 1.5 - index * 0.6) * 3 +
				weights.find * (center * 1.6 + Math.sin(time * 3 - index * 0.8) * 1.1) +
				weights.read * Math.sin(time * 2 - index * 0.7) * 0.8 +
				weights.work * Math.sin(time * 9 - index * 1.1) * 2.4 * beat +
				weights.write * (-2 + Math.sin(time * 5 + index * 0.9) * 2.6);
			const split = state.broken * (index % 2 ? 4.5 : -4.5);
			slice.style.opacity = String(round(1 - depth * (weights.wait > 0.5 ? 0.62 : 0.8)));
			slice.style.transform = `translateX(${round(depth * (sway + split))}px)`;
			copy.style.transform = `translateY(${round(tall * stretch - index * step)}px) scaleY(${-round(stretch)})`;
		});
	};
	const drawMirrors = () => {
		drawMirror(
			mirror,
			18,
			0.62 + 0.36 * weights.wait - 0.1 * weights.write,
			1 + weights.think * 0.34 * Math.sin(time * 1.25) - weights.write * 0.2,
		);
		if (thumb) drawMirror(thumb.mirror, thumb.x + 20, 0.85, 1);
		if (caption) {
			drawMirror(
				caption.mirror,
				caption.x + 50,
				0.4 * weights.read * (thumb ? 0.5 : 1) + 0.5 * weights.wait,
				1,
			);
		}
	};

	const draw = () => {
		if (time - measured >= MEASURE_EVERY || measured > time) measure();
		if (still) {
			time = STILL[kind];
			for (const key of KINDS) weights[key] = key === kind ? 1 : 0;
		}
		const { reach } = state;
		lampNow = lamp();
		spotNow = spot();
		const beat = (time / 0.85) % 1;
		const bob =
			clamp(height(18) * 0.62, -2.2, 2.2) - 1.5 * weights.work * hump(beat, 0.12, 0.7);
		avatar.style.translate = `0 ${round(bob * clamp(state.alpha))}px`;

		const surface: Streak = [];
		const count = Math.ceil((reach + 10) / 5);
		for (let index = 0; index <= count; index++) {
			const x = -10 + ((reach + 10) * index) / count;
			const fade = clamp(Math.min((x + 11) / 24, (reach - x) / 70));
			const ripple = 0.34 * Math.sin(x * 0.045 + time * 1.1) * (1 - weights.wait);
			surface.push([x, SURFACE + height(x), fade * (0.8 + ripple)]);
		}
		const top = surface.map(([x, y]) => `${round(x)} ${round(y)}`);
		const bottom = surface
			.map(([x, , width]) => `${round(x)} ${round(SURFACE + state.sunk * SINK + 15 * clamp(width * 1.1))}`)
			.reverse();
		body.setAttribute("d", `M${[...top, ...bottom].join("L")}Z`);
		body.setAttribute("opacity", String(round(clamp(state.alpha) * 0.9)));
		const gap = 18 + (reach - 18) * 0.42;
		const broken = state.broken > 0.15;
		const half = 5 + 5 * clamp(state.broken);
		const thin = ([x, y, width]: Streak[number]): Streak[number] => [
			x,
			y,
			width * smooth((Math.abs(x - gap) - half) / 34) ** 0.7,
		];
		const pieces = broken
			? [
					surface.filter(([x]) => x < gap - half).map(thin),
					surface.filter(([x]) => x > gap + half).map(thin),
				]
			: [surface];
		if (broken && !host.hasAttribute("data-broken")) {
			crack.setAttribute("x2", String(round(reach)));
			lines[0].style.fill = `url(#${crack.id})`;
			host.toggleAttribute("data-broken", true);
		}
		const quiet = 1 - 0.45 * weights.find - 0.25 * weights.read;
		put(0, pieces, 1.9, 0.8 * quiet);
		put(1, pieces, 0.75, 0.95 * quiet);

		const lights: Streak[] = [];
		const halo: Glow[] = Array.from({ length: 4 }, () => [0, 0, 0, 0, 0]);
		if (weights.think > 0.02) {
			for (const [index, [x, phase]] of [
				[18, 0],
				[reach * 0.4, 0.37],
				[reach * 0.72, 0.7],
			].entries()) {
				const part = (time / 4.4 + phase) % 1;
				const rise = hump(part, 0.4, 0.5);
				halo[index] = [
					x + Math.sin(time * 0.5 + index * 2) * 10,
					SURFACE + 6 - rise * 5,
					22 + 30 * part,
					6 + 9 * rise,
					rise * weights.think * (index === 2 ? 0.7 : 0.95),
				];
			}
		}
		if (weights.find > 0.02) {
			const [x, way, speed] = lampNow;
			const y = SURFACE + height(x);
			halo[1] = [x, y - 1, 30, 12, weights.find];
			halo[3] = [x, y - 1, 13, 5, weights.find];
			const tail = 26 + 58 * speed;
			lights.push(
				way > 0
					? along(x - tail, x + 9, 1.7 * weights.find, -0.6)
					: along(x - 9, x + tail, 1.7 * weights.find, -0.6),
			);
			for (const [index, [down, size]] of [
				[3.4, 11],
				[6.6, 8.5],
				[9.6, 6],
				[12.4, 3.6],
			].entries()) {
				const length = size * (1.7 + 0.4 * Math.sin(time * 9 + index * 2));
				const center = x + Math.sin(time * 7 + index * 1.9) * 1.1;
				lights.push(
					streak(center - length / 2, SURFACE + down, length, 0.95 * weights.find),
				);
			}
		}
		if (weights.read > 0.02) {
			const [x, rest] = spotNow;
			const opacity = weights.read * (0.75 + 0.25 * Math.exp(-rest * 5));
			if (halo[1][4] <= opacity) halo[1] = [x, SURFACE + height(x) - 1, 26, 9, opacity];
			lights.push(along(x - 17, x + 17, 1.7 * weights.read, -0.4));
		}
		if (weights.work > 0.02) {
			const pushed = Math.floor(time / 0.85) + smooth(beat / 0.42);
			for (let index = 0; index < 5; index++) {
				const part = ((index + pushed) % 5) / 5;
				const x = 28 + part * (reach - 58);
				lights.push(along(x, x + 26, 1.9 * weights.work * hump(part, 0.14, 0.2), -0.5));
			}
			halo[0] = [18, SURFACE + 3, 30, 9, weights.work * (0.25 + 0.75 * hump(beat, 0.1, 0.8))];
		}
		if (weights.write > 0.02) {
			lights.push(...pour());
			if (halo[0][4] <= weights.write * 0.8) {
				halo[0] = [48, 18, 11, 24, weights.write * (0.4 + 0.15 * Math.sin(time * 5))];
			}
		}
		if (weights.wait > 0.02) halo[0] = [18, SURFACE + 7, 34, 9, weights.wait * 0.55];
		if (ending === "done") {
			const part = (time - endedAt) / 0.75;
			if (part < 1) {
				const x = mix(20, reach, 1 - (1 - part) ** 3);
				lights.push(along(Math.max(-4, x - 90), x, 1.9));
				halo[1] = [x, SURFACE - 1, 34, 11, 1 - part];
			}
		}
		for (const splash of splashes) {
			const age = time - splash.at;
			if (age < 0.5 && !ending) {
				halo[3] = [splash.x, SURFACE - 2, 12 + age * 50, 4 + age * 12, 1 - age * 2];
			}
		}
		put(2, lights, 1.9, 0.95);
		put(3, lights, 0.85, 1);
		for (const [index, glow] of halo.entries()) {
			shine(index, ending === "stop" || ending === "dry" ? [0, 0, 0, 0, 0] : glow);
		}
		if (ending || weights.wait > 0.5) light();
		else if (weights.find > 0.3) light(lampNow[0], 0.8 * weights.find);
		else if (weights.read > 0.3) light(spotNow[0], 0.7 * weights.read);
		else light();
		drawMirrors();
		drawBrim();
	};

	const tick = (now: number) => {
		frame = requestAnimationFrame(tick);
		const elapsed = Math.min(0.06, (now - last) / 1000);
		if (elapsed < (cost > SLOW_MS ? 0.03 : 0.012)) return;
		last = now;
		time += elapsed * state.pace;
		const started = performance.now();
		draw();
		cost = cost * 0.95 + (performance.now() - started) * 0.05;
	};
	const run = () => {
		if (frame || still || !visible || gone) return;
		last = performance.now();
		frame = requestAnimationFrame(tick);
	};
	const pause = () => {
		cancelAnimationFrame(frame);
		frame = 0;
	};
	const watcher =
		typeof IntersectionObserver === "undefined"
			? null
			: new IntersectionObserver(([entry]) => {
					visible = entry.isIntersecting;
					if (visible) run();
					else pause();
				});

	const dispose = () => {
		if (gone) return;
		gone = true;
		pause();
		watcher?.disconnect();
		springStop(state);
		springStop(weights);
		light();
		avatar.style.translate = "";
		svg.remove();
		for (const shown of [mirror, thumb?.mirror, caption?.mirror]) shown?.element.remove();
		host.style.visibility = "";
		host.removeAttribute("data-broken");
		host.removeAttribute("data-dry");
	};

	draw();
	if (!still) spring("alpha", 1, { stiffness: 60, damping: 15 });
	watcher?.observe(host);
	run();

	return {
		turn(next) {
			if (next === kind || ending) return;
			kind = next;
			measured = Number.NEGATIVE_INFINITY;
			if (still) {
				draw();
				return;
			}
			for (const key of KINDS) {
				springTo(weights, key, key === next ? 1 : 0, { stiffness: 80, damping: 18 });
			}
		},
		splash() {
			if (still || ending) return;
			splashes.push({ x: row.x + 24, at: time });
			if (splashes.length > 5) splashes.shift();
		},
		end(why) {
			if (ending || gone) return;
			ending = why;
			endedAt = time;
			// 看不见时不会再画，也就等不到它平下来
			if (still || !visible) {
				dispose();
				return;
			}
			const leave = (delay: number, options: SpringOptions) =>
				spring("alpha", 0, { ...options, delay, onDone: dispose });
			if (why !== "stop") {
				const fast = why === "fail";
				for (const key of KINDS) {
					springTo(weights, key, 0, {
						stiffness: fast ? 300 : 120,
						damping: fast ? 34 : 22,
					});
				}
			}
			if (why === "fail") {
				spring("broken", 1, { stiffness: 150, damping: 11 });
				leave(1300, { stiffness: 46, damping: 14 });
			} else if (why === "late") {
				spring("reach", 30, { stiffness: 16, damping: 8 });
				leave(900, { stiffness: 50, damping: 15 });
			} else if (why === "dry") {
				host.toggleAttribute("data-dry", true);
				spring("sunk", 1, { stiffness: 22, damping: 8.5 });
				leave(1000, { stiffness: 50, damping: 15 });
			} else if (why === "stop") {
				spring("pace", 0, { stiffness: 160, damping: 26 });
				leave(520, { stiffness: 70, damping: 17 });
			} else {
				splashes.push({ x: 18, at: time });
				leave(260, { stiffness: 26, damping: 10.4 });
			}
		},
		dispose,
	};
}
