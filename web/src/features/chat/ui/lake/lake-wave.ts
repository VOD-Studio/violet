/**
 * 会动的湖面：几层水色和一行行发亮的水线，落一滴水时水线从那里一圈圈荡开。
 * 顶点只上传一次，起伏在显卡里算，脚本每帧只递时间和水滴。平时低帧率、低分辨率，有水波时才提上去。
 * 没有 WebGL 或显卡反复被收走时露出底下的静止图；减少动态效果时只画一帧。
 */

import { bandMesh, lineMesh, type Mesh } from "./lake-mesh";
import {
	LAKE_FRAGMENT,
	LAKE_VERTEX,
	LINE_FRAGMENT,
	LINE_VERTEX,
	MAX_RIPPLES,
} from "./lake-shaders";

/** 水波多久散完，秒。没有水线的背景上，被照亮的水线要慢慢退掉，所以更久。 */
const LAKE_LIFE = 2.2;
const REVEAL_LIFE = 5.4;
/** 没有水波时一秒画几帧。 */
const IDLE_FPS = 24;
const IDLE_RATIO = 1.5;
const RIPPLE_RATIO = 2;
/** 有水波时平均每帧超过这个毫秒数，就降低分辨率；降过还慢就停在静止的一帧。 */
const SLOW_FRAME = 24;
/** 一分钟内显卡被收走超过这么多次，就不再用它。 */
const MAX_LOSSES = 3;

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
	/** 背景就是湖面：水线一直在、一直缓缓流动。否则只在水波经过时露出水线。 */
	flowing: boolean;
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
		vertices: gl.createBuffer(),
		indices: gl.createBuffer(),
		count: 0,
	};
}

type Layer = NonNullable<ReturnType<typeof createProgram>>;

function openContext(canvas: HTMLCanvasElement) {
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
	if (!bands || !lines) return null;
	gl.enable(gl.BLEND);
	gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
	gl.enableVertexAttribArray(0);
	return { gl, bands, lines };
}

function upload(gl: WebGLRenderingContext, layer: Layer, mesh: Mesh) {
	gl.bindBuffer(gl.ARRAY_BUFFER, layer.vertices);
	gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
	gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, layer.indices);
	gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
	layer.count = mesh.indices.length;
}

/**
 * 让 `scene` 的水动起来。画好一帧之前底下的静止图一直露着，之后元素带上 `data-live`。
 *
 * @param scene - 铺着背景的元素
 */
export function createLakeWave(scene: HTMLElement, { flowing }: LakeWaveOptions): LakeWave {
	const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
	const life = flowing ? LAKE_LIFE : REVEAL_LIFE;
	let canvas: HTMLCanvasElement | null = null;
	let context: ReturnType<typeof openContext> = null;
	/** 这台机器用不了显卡，不再尝试。 */
	let unavailable = false;
	/** 画得动静止的一帧，但跟不上动画。 */
	let tooSlow = false;
	let losses: number[] = [];
	let ripples: Ripple[] = [];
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

	const lose = () => {
		show(false);
		cancel();
		context = null;
		ripples = [];
		const now = performance.now();
		losses = [...losses.filter((at) => now - at < 60_000), now];
		if (losses.length > MAX_LOSSES) {
			unavailable = true;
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
		context = openContext(element);
		if (!context) {
			unavailable = true;
			element.remove();
			canvas = null;
			return false;
		}
		element.addEventListener("webglcontextlost", (event) => {
			event.preventDefault();
			if (canvas === element) lose();
		});
		scene.append(element);
		measure();
		return true;
	};

	const drawLayer = (layer: Layer, color: readonly number[], ratio: number) => {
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
		gl.drawElements(gl.TRIANGLES, layer.count, gl.UNSIGNED_SHORT, 0);
	};

	const draw = () => {
		if (!context || !canvas || size.width === 0 || size.height === 0) return;
		if (!flowing && ripples.length === 0) {
			show(false);
			return;
		}
		const { gl, bands, lines } = context;
		const ratio = Math.min(
			window.devicePixelRatio || 1,
			ripples.length > 0 ? RIPPLE_RATIO : IDLE_RATIO,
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
		const tone = TONES[document.documentElement.classList.contains("dark") ? "dark" : "light"];
		if (flowing) drawLayer(bands, tone.band, ratio);
		drawLayer(lines, tone.line, ratio);
		show(true);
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
		else if (flowing) timer = window.setTimeout(request, 1000 / IDLE_FPS - 9);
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
		ripples = tooSlow
			? []
			: ripples
					.map((ripple) => ({ ...ripple, age: ripple.age + seconds }))
					.filter(({ age }) => age < life);
		draw();
		schedule();
	}

	function resume() {
		if (document.hidden) {
			cancel();
			last = 0;
			return;
		}
		if (flowing ? !open() : !context) return;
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
		if (flowing) resume();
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
			reducedMotion?.removeEventListener?.("change", resume);
			const gl = context?.gl;
			context = null;
			show(false);
			canvas?.remove();
			canvas = null;
			gl?.getExtension("WEBGL_lose_context")?.loseContext();
		},
	};
}
