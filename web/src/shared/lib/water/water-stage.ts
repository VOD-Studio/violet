/**
 * 一页里的几层水面：垫底的湖、封面的倒影、页脚的水下，各有一块画布，共用同一个时钟、天色和水波。
 * 只在露出来时画；平时低帧率，有水波或有东西在动时才跟满；切到后台就停并藏起画布。
 * 显卡被收走会换新的，屡次收走或没有 WebGL 时宿主带上 `data-flat`，由各处样式露出静止的替代。
 */

import { prefersReducedMotion, springStop, springTo } from "../spring";
import { isBlankContext, openWaterContext } from "./gl";
import { MAX_RIPPLES } from "./lake-shaders";

/** 水波多久散完，秒，与湖面着色器里的一致。 */
const RIPPLE_LIFE = 2.2;
const IDLE_FPS = 24;
/** 动起来时平均每帧超过这个毫秒数，就降低分辨率。 */
const SLOW_FRAME = 23;
const JUDGE_FRAMES = 40;
const MIN_RATIO = 0.7;
/** 同时最多占用几块画布；手机浏览器只给得起十来块，超过就会收走最早的。 */
const MAX_LIVE = 7;
/** 显卡被收走超过这么多次，就不再用它。 */
const MAX_LOSSES = 4;
/** 换深浅时天色走完要一秒多，比界面淡过去慢。 */
const SKY = { stiffness: 15, damping: 7.7 };

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));

/** 画一帧要用到的东西。长度都是 CSS 像素，水波坐标相对这一层的左上角。 */
export interface WaterFrame {
	width: number;
	height: number;
	/** 画布像素与 CSS 像素之比。 */
	ratio: number;
	/** 秒，全页共用。 */
	time: number;
	/** 离上一次画过了多久，秒。 */
	elapsed: number;
	/** 天色：0 是白天，1 是夜里。 */
	dusk: number;
	/** 每圈四个数：x、y、已过的秒数、推开水线的像素。 */
	ripples: Float32Array;
}

/** 一层水面的画法，随显卡上下文新建。 */
export interface WaterPainter {
	resize?: (width: number, height: number) => void;
	/** 返回 false 表示贴图还没到，画布先不露出来。 */
	draw: (frame: WaterFrame) => boolean | undefined;
}

export interface WaterSceneOptions {
	/** 盖满画布的宿主，需要是定位元素。 */
	host: HTMLElement;
	/** 着色器编不过时返回空。`redraw` 供贴图下载好以后调用。 */
	open: (gl: WebGLRenderingContext, redraw: () => void) => WaterPainter | null;
	maxRatio: number;
	/** 露出来时一直跟满帧率。 */
	lively?: boolean;
}

export interface WaterScene {
	/** 被别的东西整个盖住时传 false，停下不画。 */
	setVisible: (visible: boolean) => void;
	/** 内容变了，尽快重画一帧。 */
	redraw: () => void;
	dispose: () => void;
}

export interface WaterStage {
	addScene: (options: WaterSceneOptions) => WaterScene;
	/** 在视口坐标处落一滴水，`strength` 是水线最多被推开的像素。 */
	drop: (clientX: number, clientY: number, strength?: number) => void;
	/** 天色变化时逐帧通知，立即先调用一次。返回取消订阅。 */
	onDusk: (listener: (dusk: number) => void) => () => void;
	dispose: () => void;
}

/** 两组数按天色取中间值，两头变得慢一些。 */
export function mixByDusk(day: readonly number[], night: readonly number[], dusk: number) {
	const t = clamp(dusk);
	const eased = t * t * (3 - 2 * t);
	return day.map((value, index) => value + (night[index] - value) * eased);
}

interface Ripple {
	x: number;
	/** 页面坐标，滚动时跟着内容走。 */
	pageY: number;
	age: number;
	strength: number;
}

export function createWaterStage(): WaterStage {
	const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
	const isDark = () => document.documentElement.classList.contains("dark");
	const scenes = new Set<{
		lively: boolean;
		active: () => boolean;
		draw: () => void;
		hide: () => void;
		measure: () => void;
		live: () => boolean;
		/** 占着画布但没露出来时，是什么时候滚出去的；否则为空。 */
		idleSince: () => number | null;
		release: () => void;
	}>();
	const listeners = new Set<(dusk: number) => void>();
	let ripples: Ripple[] = [];
	let time = 0;
	let last = 0;
	let frame = 0;
	let timer = 0;
	let disposed = false;
	let cap = Number.POSITIVE_INFINITY;
	let judged = { frames: 0, spent: 0 };

	const sky = {
		dusk: isDark() ? 1 : 0,
		paint() {
			for (const listener of listeners) listener(clamp(sky.dusk));
			if (reducedMotion?.matches) for (const scene of scenes) scene.draw();
			else request();
		},
	};

	const lively = () => [...scenes].some((scene) => scene.lively && scene.active());

	/** `soon` 为 false 时按低帧率排下一帧。 */
	function request(soon = true) {
		if (disposed || frame || document.hidden || reducedMotion?.matches) return;
		window.clearTimeout(timer);
		const run = () => {
			frame ||= requestAnimationFrame(step);
		};
		if (soon) run();
		else timer = window.setTimeout(run, 1000 / IDLE_FPS - 9);
	}

	/** 跟不上就降低分辨率。 */
	const judge = (elapsed: number) => {
		judged = { frames: judged.frames + 1, spent: judged.spent + elapsed };
		if (judged.frames < JUDGE_FRAMES) return;
		if (judged.spent / judged.frames > SLOW_FRAME) {
			cap = Number.isFinite(cap) ? Math.max(MIN_RATIO, cap * 0.8) : 1;
		}
		judged = { frames: 0, spent: 0 };
	};

	function step(now: number) {
		frame = 0;
		const elapsed = last ? now - last : 16;
		last = now;
		const seconds = Math.min(0.09, elapsed / 1000);
		time += seconds;
		const busy = ripples.length > 0 || lively();
		if (busy && elapsed < 300) judge(elapsed);
		ripples = ripples
			.map((ripple) => ({ ...ripple, age: ripple.age + seconds }))
			.filter(({ age }) => age < RIPPLE_LIFE);
		for (const scene of scenes) scene.draw();
		if ([...scenes].some((scene) => scene.active())) {
			request(ripples.length > 0 || lively());
		} else {
			last = 0;
		}
	}

	const resume = () => {
		if (document.hidden) {
			window.clearTimeout(timer);
			cancelAnimationFrame(frame);
			frame = 0;
			last = 0;
			for (const scene of scenes) scene.hide();
			return;
		}
		for (const scene of scenes) {
			scene.measure();
			scene.draw();
		}
		request();
	};

	let skyTo = sky.dusk;
	const themed = new MutationObserver(() => {
		const to = isDark() ? 1 : 0;
		if (to === skyTo) return;
		skyTo = to;
		springTo(sky, "dusk", to, SKY);
	});
	themed.observe(document.documentElement, { attributeFilter: ["class"] });
	document.addEventListener("visibilitychange", resume);
	window.addEventListener("pageshow", resume);
	reducedMotion?.addEventListener?.("change", resume);

	/** 要开新画布时，先把滚出去最久的那块让出来。 */
	const makeRoom = () => {
		if ([...scenes].filter((scene) => scene.live()).length < MAX_LIVE) return;
		let oldest: { since: number; release: () => void } | undefined;
		for (const scene of scenes) {
			const since = scene.idleSince();
			if (since !== null && since < (oldest?.since ?? Number.POSITIVE_INFINITY)) {
				oldest = { since, release: scene.release };
			}
		}
		oldest?.release();
	};

	const addScene = (options: WaterSceneOptions): WaterScene => {
		const { host } = options;
		const values = new Float32Array(MAX_RIPPLES * 4);
		let canvas: HTMLCanvasElement | null = null;
		let gl: WebGLRenderingContext | null = null;
		let painter: WaterPainter | null = null;
		let width = 0;
		let height = 0;
		let losses = 0;
		let flat = false;
		let fresh = false;
		let onScreen = true;
		let uncovered = true;
		let drawnAt = 0;
		let leftAt = 0;

		const hide = () => {
			if (canvas) canvas.style.visibility = "hidden";
		};

		/** 先换下画布再收回显卡，这样不会当成被系统收走。 */
		const release = () => {
			const context = gl;
			const element = canvas;
			canvas = null;
			gl = null;
			painter = null;
			context?.getExtension("WEBGL_lose_context")?.loseContext();
			element?.remove();
		};

		const giveUp = () => {
			flat = true;
			gl = null;
			painter = null;
			canvas?.remove();
			canvas = null;
			host.toggleAttribute("data-flat", true);
		};

		const open = () => {
			canvas?.remove();
			makeRoom();
			const element = document.createElement("canvas");
			element.style.cssText =
				"position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:0;transition:opacity .4s ease-out";
			element.setAttribute("aria-hidden", "true");
			element.addEventListener("webglcontextlost", (event) => {
				event.preventDefault();
				if (canvas !== element) return;
				hide();
				gl = null;
				painter = null;
				losses++;
				if (losses > MAX_LOSSES) giveUp();
				else request();
			});
			canvas = element;
			gl = openWaterContext(element);
			painter = gl && options.open(gl, () => scene.draw());
			if (!gl || !painter) {
				giveUp();
				return;
			}
			fresh = true;
			host.append(element);
			painter.resize?.(width, height);
		};

		const scene = {
			lively: options.lively ?? false,
			active: () => width > 0 && height > 0 && onScreen && uncovered && !flat,
			live: () => canvas !== null,
			idleSince: () => (canvas && !onScreen ? leftAt : null),
			release,
			hide,
			measure() {
				const next = { width: host.clientWidth, height: host.clientHeight };
				if (next.width === width && next.height === height) return;
				width = next.width;
				height = next.height;
				if (width > 0 && height > 0) painter?.resize?.(width, height);
			},
			draw() {
				if (!scene.active() || document.hidden) return;
				if (!gl || gl.isContextLost()) open();
				if (!gl || !painter || !canvas) return;
				const ratio = Math.min(window.devicePixelRatio || 1, options.maxRatio, cap);
				const pixels = [Math.round(width * ratio), Math.round(height * ratio)];
				if (canvas.width !== pixels[0] || canvas.height !== pixels[1]) {
					[canvas.width, canvas.height] = pixels;
				}
				const bounds = host.getBoundingClientRect();
				values.fill(0);
				for (const [index, { x, pageY, age, strength }] of ripples.entries()) {
					const y = pageY - window.scrollY;
					values.set([x - bounds.left, y - bounds.top, age, strength], index * 4);
				}
				gl.viewport(0, 0, pixels[0], pixels[1]);
				gl.clearColor(0, 0, 0, 0);
				gl.clear(gl.COLOR_BUFFER_BIT);
				const drawn = painter.draw({
					width,
					height,
					ratio,
					time,
					elapsed: clamp(time - drawnAt, 0, 0.1),
					dusk: clamp(sky.dusk),
					ripples: values,
				});
				drawnAt = time;
				if (drawn === false) return;
				if (fresh) {
					fresh = false;
					if (isBlankContext(gl)) {
						giveUp();
						return;
					}
				}
				canvas.style.visibility = "";
				canvas.style.opacity = "1";
			},
		};

		const resized =
			typeof ResizeObserver === "undefined"
				? undefined
				: new ResizeObserver(() => {
						scene.measure();
						scene.draw();
						request();
					});
		resized?.observe(host);
		const seen =
			typeof IntersectionObserver === "undefined"
				? undefined
				: new IntersectionObserver(
						(entries) => {
							onScreen = entries.at(-1)?.isIntersecting ?? true;
							if (!onScreen) {
								leftAt = time;
								return;
							}
							scene.draw();
							request();
						},
						{ rootMargin: "40px" },
					);
		seen?.observe(host);
		scenes.add(scene);
		scene.measure();
		request();

		return {
			setVisible(visible) {
				uncovered = visible;
				if (visible) request();
			},
			redraw() {
				if (reducedMotion?.matches) scene.draw();
				else request();
			},
			dispose() {
				scenes.delete(scene);
				resized?.disconnect();
				seen?.disconnect();
				release();
				host.removeAttribute("data-flat");
			},
		};
	};

	return {
		addScene,
		drop(clientX, clientY, strength = 9) {
			if (prefersReducedMotion()) return;
			const ripple = { x: clientX, pageY: clientY + window.scrollY, age: 0, strength };
			ripples = [...ripples, ripple].slice(-MAX_RIPPLES);
			request();
		},
		onDusk(listener) {
			listeners.add(listener);
			listener(clamp(sky.dusk));
			return () => listeners.delete(listener);
		},
		dispose() {
			disposed = true;
			window.clearTimeout(timer);
			cancelAnimationFrame(frame);
			springStop(sky);
			themed.disconnect();
			listeners.clear();
			document.removeEventListener("visibilitychange", resume);
			window.removeEventListener("pageshow", resume);
			reducedMotion?.removeEventListener?.("change", resume);
		},
	};
}
