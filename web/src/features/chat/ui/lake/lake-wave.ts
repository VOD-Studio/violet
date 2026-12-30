/**
 * 会动的对话背景：湖面是几层水色和一行行发亮的水线，落墨、水底的光和水珠缓缓挪动，素面只在有水波时画。
 * 落一滴水时水线从那里一圈圈荡开。形状都在显卡里算，脚本每帧只递时间和水滴。
 * 平时低帧率、低分辨率，有水波时才提上去；切到后台就停并藏起画布。
 * 画布画好一帧才露出来，没有 WebGL 或显卡被收走时露出底下的静止图；减少动态效果时不动。
 */

import type { ChatBackground } from "../../model/appearance-background";
import { createDropSlides, type DropSlides } from "./drop-slides";
import { bandMesh, lineMesh, type Mesh } from "./lake-mesh";
import {
	LAKE_FRAGMENT,
	LAKE_VERTEX,
	LINE_FRAGMENT,
	LINE_VERTEX,
	MAX_RIPPLES,
} from "./lake-shaders";
import mapDrops from "./map-drops.webp";
import mapDropsDark from "./map-drops-dark.webp";
import mapDropsLight from "./map-drops-light.webp";
import mapInk from "./map-ink.webp";
import mapLight from "./map-light.webp";
import { DROPS_FRAGMENT, INK_FRAGMENT, LIGHT_FRAGMENT, SCENE_VERTEX } from "./scene-shaders";

/** 水波多久散完，秒。没有水线的背景上，被照亮的水线要慢慢退掉，所以更久。 */
const LAKE_LIFE = 2.2;
const REVEAL_LIFE = 5.4;
/** 没有水波时一秒画几帧。水珠没有在滑时几乎不动，可以更慢。 */
const IDLE_FPS = 24;
const DROPS_FPS = 10;
const SLIDING_FPS = 30;
/** 没有水波和有水波时的分辨率。落墨和光斑本来就是柔的，低一些看不出来。 */
const RATIOS: Record<ChatBackground, readonly [idle: number, rippling: number]> = {
	lake: [1.5, 2],
	plain: [1.5, 2],
	drops: [1.5, 1.5],
	ink: [1, 1.25],
	light: [1, 1.25],
};
/** 有水波时平均每帧超过这个毫秒数，就降低分辨率；降过还慢就停在静止的一帧。 */
const SLOW_FRAME = 24;
/** 一分钟内显卡被收走超过这么多次，就不再用它。 */
const MAX_LOSSES = 3;
/** 停用显卡后，过这么多毫秒再回到前台时重新试一次。 */
const RETRY_AFTER = 60_000;
/** 静止图的尺寸，画布里按同样的方式铺满并贴住右上角。 */
const IMAGE = { width: 1920, height: 1200 };

const SCENES = {
	ink: { fragment: INK_FRAGMENT, image: { light: mapInk, dark: mapInk } },
	light: { fragment: LIGHT_FRAGMENT, image: { light: mapLight, dark: mapLight } },
	drops: { fragment: DROPS_FRAGMENT, image: { light: mapDropsLight, dark: mapDropsDark } },
} as const;

type SceneName = keyof typeof SCENES;
const isScene = (background: ChatBackground): background is SceneName =>
	Object.hasOwn(SCENES, background);

const TONES = {
	light: { band: [0.643, 0.816, 0.875, 1], line: [1, 1, 1, 0.82] },
	dark: { band: [0.039, 0.165, 0.216, 1], line: [0.42, 0.74, 0.86, 0.32] },
} as const;

interface Ripple {
	x: number;
	y: number;
	age: number;
	strength: number;
}

export interface LakeWaveOptions {
	/** 湖面的水线一直在，其他背景只在水波经过时露出水线。 */
	background: ChatBackground;
}

/** 湖面上的水波。 */
export interface LakeWave {
	/** 在视口坐标处落一滴水，`strength` 是水线最多被推开的像素。 */
	drop: (clientX: number, clientY: number, strength?: number) => void;
	dispose: () => void;
}

function createProgram(gl: WebGLRenderingContext, vertex: string, fragment: string) {
	const program = gl.createProgram();
	if (!program) return null;
	for (const [type, source] of [
		[gl.VERTEX_SHADER, vertex],
		[gl.FRAGMENT_SHADER, fragment],
	] as const) {
		const shader = gl.createShader(type);
		if (!shader) return null;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		gl.attachShader(program, shader);
	}
	gl.bindAttribLocation(program, 0, "a");
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
	const at = (name: string) => gl.getUniformLocation(program, name);
	return {
		program,
		size: at("size"),
		ratio: at("ratio"),
		time: at("time"),
		ripples: at("ripples[0]"),
		color: at("color"),
		reveal: at("reveal"),
		image: at("image"),
		cells: at("cells"),
		cover: at("cover"),
		dark: at("dark"),
		beads: at("beads[0]"),
		trails: at("trails[0]"),
		vertices: gl.createBuffer(),
		indices: gl.createBuffer(),
		count: 0,
	};
}

type Layer = NonNullable<ReturnType<typeof createProgram>>;

function openContext(canvas: HTMLCanvasElement, background: ChatBackground) {
	const gl = canvas.getContext("webgl", {
		alpha: true,
		antialias: false,
		depth: false,
		stencil: false,
		powerPreference: "low-power",
	});
	if (!gl || gl.isContextLost()) return null;
	const bands = createProgram(gl, LAKE_VERTEX, LAKE_FRAGMENT);
	const lines = createProgram(gl, LINE_VERTEX, LINE_FRAGMENT);
	const scene = isScene(background)
		? createProgram(gl, SCENE_VERTEX, SCENES[background].fragment)
		: null;
	if (!bands || !lines || (isScene(background) && !scene)) return null;
	if (scene) {
		upload(gl, scene, {
			vertices: new Float32Array([-1, -1, 0, 0, 3, -1, 0, 0, -1, 3, 0, 0]),
			indices: new Uint16Array([0, 1, 2]),
		});
	}
	gl.enable(gl.BLEND);
	gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
	gl.enableVertexAttribArray(0);
	return { gl, bands, lines, scene, textures: new Map<string, WebGLTexture | null>() };
}

function upload(gl: WebGLRenderingContext, layer: Layer, mesh: Mesh) {
	gl.bindBuffer(gl.ARRAY_BUFFER, layer.vertices);
	gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
	gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, layer.indices);
	gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
	layer.count = mesh.indices.length;
}

function createTexture(gl: WebGLRenderingContext, image: HTMLImageElement, exact: boolean) {
	const texture = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, texture);
	// 图里存的是数据，不能按颜色配置换算
	gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, 0);
	const filter = exact ? gl.NEAREST : gl.LINEAR;
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
	return texture;
}

/** 有的安卓机上下文坏了却不报丢失，画出来一片白；正常的背景左下角不会是纯白。 */
function isBroken(gl: WebGLRenderingContext) {
	const pixel = new Uint8Array(4);
	gl.readPixels(gl.drawingBufferWidth >> 2, 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
	return gl.getError() !== 0 || pixel.every((value) => value > 252);
}

/**
 * 让 `scene` 的水动起来。画好一帧之前底下的静止图一直露着；湖面画出来以后元素带上 `data-live`，
 * 画布用不了时带上 `data-flat`，静止图改为极慢地飘。
 *
 * @param scene - 铺着背景的元素
 */
export function createLakeWave(scene: HTMLElement, { background }: LakeWaveOptions): LakeWave {
	const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
	const flowing = background === "lake";
	/** 没有水波时也一直在动。 */
	const moving = background !== "plain";
	const slides: DropSlides | null = background === "drops" ? createDropSlides() : null;
	const life = flowing ? LAKE_LIFE : REVEAL_LIFE;
	let canvas: HTMLCanvasElement | null = null;
	let context: ReturnType<typeof openContext> = null;
	/** 这台机器用不了显卡，不再尝试。 */
	let unavailable = false;
	/** 画得动静止的一帧，但跟不上动画。 */
	let tooSlow = false;
	let losses: number[] = [];
	let ripples: Ripple[] = [];
	/** 新画布还没有画过。 */
	let fresh = false;
	let size = { width: 0, height: 0 };
	let maxRatio = Number.POSITIVE_INFINITY;
	let time = 0;
	let last = 0;
	let frame = 0;
	let timer = 0;
	let reopening = 0;
	let rippleFrames = 0;
	let rippleTime = 0;

	const still = () => tooSlow || reducedMotion?.matches === true;

	const show = (visible: boolean) => {
		if (canvas) canvas.style.visibility = visible ? "" : "hidden";
		scene.toggleAttribute("data-live", visible && flowing);
	};

	const cancel = () => {
		window.clearTimeout(timer);
		cancelAnimationFrame(frame);
	};

	const giveUp = () => {
		unavailable = true;
		show(false);
		canvas?.remove();
		canvas = null;
		context = null;
		scene.toggleAttribute("data-flat", true);
	};

	const lose = () => {
		show(false);
		cancel();
		context = null;
		ripples = [];
		const now = performance.now();
		losses = [...losses.filter((at) => now - at < 60_000), now];
		if (losses.length > MAX_LOSSES) {
			giveUp();
			return;
		}
		window.clearTimeout(reopening);
		reopening = window.setTimeout(resume, 260 * losses.length);
	};

	const measure = () => {
		size = { width: scene.clientWidth, height: scene.clientHeight };
		if (!context || size.width === 0 || size.height === 0) return;
		upload(context.gl, context.bands, bandMesh(size.width));
		upload(context.gl, context.lines, lineMesh(size.width, size.height));
	};

	/** 备好画布和着色器。返回是否能画。 */
	const open = () => {
		if (context) return true;
		if (unavailable) return false;
		canvas?.remove();
		const element = document.createElement("canvas");
		element.className = "chat-lake-canvas";
		canvas = element;
		show(false);
		context = openContext(element, background);
		if (!context) {
			giveUp();
			return false;
		}
		fresh = true;
		scene.removeAttribute("data-flat");
		element.addEventListener("webglcontextlost", (event) => {
			event.preventDefault();
			if (canvas === element) lose();
		});
		scene.append(element);
		measure();
		return true;
	};

	/** 取一张贴图；第一次取时开始下载，下载好了再画。取不到时返回空。 */
	const texture = (source: string, exact = false) => {
		const current = context;
		if (!current) return null;
		const known = current.textures.get(source);
		if (known !== undefined) return known;
		current.textures.set(source, null);
		const image = new Image();
		image.onload = () => {
			if (context !== current || current.gl.isContextLost()) return;
			current.textures.set(source, createTexture(current.gl, image, exact));
			resume();
		};
		image.onerror = () => {
			if (context === current) giveUp();
		};
		image.src = source;
		return null;
	};

	const isDark = () => document.documentElement.classList.contains("dark");

	/** 落墨、水底的光、水珠铺满画面的那一层。贴图还没到时返回 false。 */
	const drawScene = (ratio: number) => {
		if (!context?.scene || !isScene(background)) return true;
		const { gl, scene: layer } = context;
		const dark = isDark();
		const image = texture(SCENES[background].image[dark ? "dark" : "light"]);
		const cells = slides ? texture(mapDrops, true) : null;
		if (!image || (slides && !cells)) return false;
		drawLayer(layer, [0, 0, 0, 0], ratio, () => {
			const scale = Math.max(size.width / IMAGE.width, size.height / IMAGE.height);
			const width = IMAGE.width * scale;
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, image);
			gl.uniform1i(layer.image, 0);
			gl.uniform1f(layer.dark, dark ? 1 : 0);
			gl.uniform4f(layer.cover, size.width - width, 0, width, IMAGE.height * scale);
			if (!slides) return;
			gl.activeTexture(gl.TEXTURE1);
			gl.bindTexture(gl.TEXTURE_2D, cells);
			gl.uniform1i(layer.cells, 1);
			const { beads, trails } = slides.uniforms();
			gl.uniform4fv(layer.beads, beads);
			gl.uniform4fv(layer.trails, trails);
		});
		return true;
	};

	const drawLayer = (
		layer: Layer,
		color: readonly number[],
		ratio: number,
		prepare?: () => void,
	) => {
		if (!context) return;
		const { gl } = context;
		const values = new Float32Array(MAX_RIPPLES * 4);
		for (const [index, { x, y, age, strength }] of ripples.entries()) {
			values.set([x, y, age, strength], index * 4);
		}
		// biome-ignore lint/correctness/useHookAtTopLevel: 这是 WebGL 的方法，不是 React hook
		gl.useProgram(layer.program);
		gl.bindBuffer(gl.ARRAY_BUFFER, layer.vertices);
		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, layer.indices);
		gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
		gl.uniform2f(layer.size, size.width, size.height);
		gl.uniform1f(layer.ratio, ratio);
		gl.uniform1f(layer.time, time);
		gl.uniform4fv(layer.ripples, values);
		gl.uniform4fv(layer.color, color);
		gl.uniform1f(layer.reveal, flowing ? 0 : 1);
		prepare?.();
		gl.drawElements(gl.TRIANGLES, layer.count, gl.UNSIGNED_SHORT, 0);
	};

	const draw = () => {
		if (!context || !canvas || document.hidden || size.width === 0 || size.height === 0) return;
		if (context.gl.isContextLost()) {
			lose();
			return;
		}
		if (!moving && ripples.length === 0) {
			show(false);
			return;
		}
		const { gl, bands, lines } = context;
		const ratio = Math.min(
			window.devicePixelRatio || 1,
			RATIOS[background][ripples.length > 0 ? 1 : 0],
			maxRatio,
		);
		const width = Math.round(size.width * ratio);
		const height = Math.round(size.height * ratio);
		if (canvas.width !== width || canvas.height !== height) {
			canvas.width = width;
			canvas.height = height;
		}
		gl.viewport(0, 0, width, height);
		gl.clearColor(0, 0, 0, 0);
		gl.clear(gl.COLOR_BUFFER_BIT);
		if (!drawScene(ratio)) {
			show(false);
			return;
		}
		const tone = TONES[isDark() ? "dark" : "light"];
		if (flowing) drawLayer(bands, tone.band, ratio);
		if (flowing || ripples.length > 0) drawLayer(lines, tone.line, ratio);
		if (fresh) {
			fresh = false;
			if (isBroken(gl)) {
				giveUp();
				return;
			}
		}
		show(true);
	};

	const idleFPS = () => {
		if (!slides) return IDLE_FPS;
		return slides.sliding(size.height) ? SLIDING_FPS : DROPS_FPS;
	};

	/** 有水波时连着画，没有时隔一会儿画一帧，不需要画就停下。 */
	const schedule = () => {
		cancel();
		if (!context || document.hidden || still()) {
			last = 0;
			return;
		}
		const request = () => {
			frame = requestAnimationFrame(step);
		};
		if (ripples.length > 0) request();
		else if (moving) timer = window.setTimeout(request, 1000 / idleFPS() - 9);
		else last = 0;
	};

	/** 看这台机器跟不跟得上，跟不上就降级。 */
	const judge = (elapsed: number) => {
		if (elapsed > 400) return;
		rippleFrames++;
		rippleTime += elapsed;
		if (rippleFrames < 30) return;
		const slow = rippleTime / rippleFrames > SLOW_FRAME;
		rippleFrames = 0;
		rippleTime = 0;
		if (!slow) return;
		if (maxRatio > 1) maxRatio = 1;
		else tooSlow = true;
	};

	function step(now: number) {
		const elapsed = last ? now - last : 16;
		last = now;
		if (ripples.length > 0) judge(elapsed);
		const seconds = Math.min(0.09, elapsed / 1000);
		time += seconds;
		slides?.advance(seconds, size);
		ripples = tooSlow
			? []
			: ripples
					.map((ripple) => ({ ...ripple, age: ripple.age + seconds }))
					.filter(({ age }) => age < life);
		draw();
		schedule();
	}

	/** 停下并藏起画布：后台时显卡可能被收走，回来画好一帧再露出来。 */
	function rest() {
		cancel();
		last = 0;
		show(false);
	}

	function resume() {
		if (document.hidden) {
			rest();
			return;
		}
		// 其他背景不动的样子就是静止图，不必占用显卡
		if (still() && !flowing) {
			rest();
			return;
		}
		if (unavailable && performance.now() - (losses.at(-1) ?? Infinity) > RETRY_AFTER) {
			unavailable = false;
			losses = [];
		}
		if (context?.gl.isContextLost()) context = null;
		if (moving ? !open() : !context) return;
		draw();
		schedule();
	}

	const ring = (x: number, y: number) => {
		const element = document.createElement("i");
		element.className = "chat-lake-ring";
		element.style.cssText = `left:${x - 200}px;top:${y - 90}px;width:400px;height:180px`;
		scene.append(element);
		const animation = element.animate?.(
			[
				{ transform: "scale(0.12)", opacity: 0.5 },
				{ transform: "scale(1)", opacity: 0 },
			],
			{ duration: 1100, easing: "cubic-bezier(0.2, 0.6, 0.3, 1)" },
		);
		if (animation) animation.onfinish = () => element.remove();
		else element.remove();
	};

	// 着色器放到空闲时编译，不挡住进入聊天的第一屏
	const start = () => {
		if (moving) resume();
		else if (!still()) open();
	};
	const idle = window.requestIdleCallback?.(start);
	const delayed = idle === undefined ? window.setTimeout(start, 200) : undefined;

	const resized =
		typeof ResizeObserver === "undefined"
			? undefined
			: new ResizeObserver(() => {
					if (!context) return;
					measure();
					draw();
				});
	resized?.observe(scene);
	const themed = new MutationObserver(draw);
	themed.observe(document.documentElement, { attributeFilter: ["class"] });
	document.addEventListener("visibilitychange", resume);
	window.addEventListener("pagehide", rest);
	window.addEventListener("pageshow", resume);
	reducedMotion?.addEventListener?.("change", resume);

	return {
		drop(clientX, clientY, strength = 9) {
			if (reducedMotion?.matches) return;
			const bounds = scene.getBoundingClientRect();
			const x = clientX - bounds.left;
			const y = clientY - bounds.top;
			if (tooSlow || !open()) {
				ring(x, y);
				return;
			}
			ripples = [...ripples, { x, y, age: 0, strength }].slice(-MAX_RIPPLES);
			schedule();
		},
		dispose() {
			if (idle !== undefined) window.cancelIdleCallback(idle);
			window.clearTimeout(delayed);
			window.clearTimeout(reopening);
			cancel();
			resized?.disconnect();
			themed.disconnect();
			document.removeEventListener("visibilitychange", resume);
			window.removeEventListener("pagehide", rest);
			window.removeEventListener("pageshow", resume);
			reducedMotion?.removeEventListener?.("change", resume);
			const gl = context?.gl;
			context = null;
			show(false);
			scene.removeAttribute("data-flat");
			canvas?.remove();
			canvas = null;
			gl?.getExtension("WEBGL_lose_context")?.loseContext();
		},
	};
}
