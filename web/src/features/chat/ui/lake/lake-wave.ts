/**
 * 水波：背景图始终静止，只在波纹经过的那一块上叠一层很短的画面，画完就收起。
 * 画不动时逐级降低分辨率，仍然画不动或没有 WebGL 时退回一圈会散开的光；减少动态效果时什么也不做。
 */

/** 一次水波多久画完，秒。 */
const LIFE = 2.6;
/** 波前每秒走多远，与着色器里的速度一致。 */
const SPEED = 400;
/** 波前外侧还看得见的宽度。 */
const MARGIN = 110;
const REACH = SPEED * LIFE + MARGIN;
const MAX_RIPPLES = 6;
/** 一次水波平均每帧超过这个毫秒数，就算这台机器画不动。 */
const SLOW_FRAME = 22;

const VERTEX = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
/** 波的坡度让背景图错开一点，亮边和暗边也由坡度算出来。坐标是湖面内的 CSS 像素。 */
const FRAGMENT = `precision highp float;
uniform vec2 origin;uniform float height;uniform float ratio;uniform sampler2D image;uniform vec4 cover;uniform float textured;
uniform vec4 ripples[${MAX_RIPPLES}];uniform vec3 light;uniform vec3 dark;uniform vec2 gain;
void main(){
	vec2 at=origin+vec2(gl_FragCoord.x,height-gl_FragCoord.y)/ratio,slope=vec2(0.);float energy=0.;
	for(int i=0;i<${MAX_RIPPLES};i++){
		vec4 r=ripples[i];if(r.w<=0.)continue;
		vec2 v=at-r.xy;float d=length(v)+.001,t=r.z,band=54.+t*26.,front=t*${SPEED}.;
		float amp=r.w*exp(-t*.75)/sqrt(1.+d/260.)*min(1.,t*9.),z=(d-front)/band,w=exp(-z*z*.75);
		if(z<0.)w=max(w,exp(z*.62)*.55)*smoothstep(-6.,-1.,z)+w*(1.-smoothstep(-6.,-1.,z));
		slope+=v/d*sin(z*4.4)*w*amp;energy+=w*amp;
	}
	float mask=smoothstep(0.,.16,energy);if(mask<=0.){gl_FragColor=vec4(0.);return;}
	vec4 color=vec4(0.);
	if(textured>.5)color=vec4(texture2D(image,clamp((at+slope*30.-cover.xy)/cover.zw,0.,1.)).rgb,1.)*mask;
	float g=dot(slope,vec2(-.55,-.83)),hi=max(g,0.),lo=max(-g,0.);
	hi=min(hi*gain.x+pow(hi,3.)*.9,.85);lo=min(lo*gain.y,.6);
	color=mix(color,vec4(dark,1.),lo);gl_FragColor=mix(color,vec4(light,1.),hi);
}`;
const TONES = {
	light: { light: [1, 1, 1], dark: [0.2, 0.56, 0.68], gain: [1.1, 0.62] },
	dark: { light: [0.42, 0.78, 0.88], dark: [0, 0.06, 0.1], gain: [0.95, 0.7] },
} as const;

interface Ripple {
	x: number;
	y: number;
	age: number;
	strength: number;
}

/** 湖面上的水波。 */
export interface LakeWave {
	/** 在视口坐标处落一滴水，`strength` 约 0.5 到 1.3。 */
	drop: (clientX: number, clientY: number, strength?: number) => void;
	dispose: () => void;
}

function openContext(canvas: HTMLCanvasElement) {
	const gl = canvas.getContext("webgl", {
		alpha: true,
		antialias: false,
		depth: false,
		stencil: false,
		powerPreference: "low-power",
	});
	const program = gl?.createProgram();
	if (!gl || !program) return null;
	for (const [type, source] of [
		[gl.VERTEX_SHADER, VERTEX],
		[gl.FRAGMENT_SHADER, FRAGMENT],
	] as const) {
		const shader = gl.createShader(type);
		if (!shader) return null;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		gl.attachShader(program, shader);
	}
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
	// biome-ignore lint/correctness/useHookAtTopLevel: 这是 WebGL 的方法，不是 React hook
	gl.useProgram(program);
	gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
	const position = gl.getAttribLocation(program, "p");
	gl.enableVertexAttribArray(position);
	gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
	const locations = new Map<string, WebGLUniformLocation | null>();
	const at = (name: string) => {
		if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
		return locations.get(name) ?? null;
	};
	return { gl, at };
}

/**
 * 在 `scene` 上准备水波。着色器和背景图在页面空闲时先备好，点下去不用等编译。
 *
 * @param scene - 铺着背景图的元素，图按 `cover` 贴右上角
 */
export function createLakeWave(scene: HTMLElement): LakeWave {
	let canvas: HTMLCanvasElement | null = null;
	let context: ReturnType<typeof openContext> | undefined;
	let ripples: Ripple[] = [];
	let frame = 0;
	let last = 0;
	/** 画布盖住的那一块，湖面内的 CSS 像素。 */
	let box = { x: 0, y: 0, width: 0, height: 0 };
	let lake = { width: 0, height: 0 };
	let texture: { url: string; width: number; height: number } | null = null;
	let loading = "";
	/** 画布一个 CSS 像素对应几个点。 */
	let ratio = Math.min(1.5, window.devicePixelRatio || 1);
	let started = 0;
	let frames = 0;
	let tooSlow = false;

	const loadTexture = () => {
		const url = /^url\(["']?(.*?)["']?\)$/.exec(getComputedStyle(scene).backgroundImage)?.[1];
		if (!url) {
			texture = null;
			return;
		}
		if (texture?.url === url || loading === url) return;
		texture = null;
		loading = url;
		const image = new Image();
		image.onload = () => {
			const gl = context?.gl;
			if (!gl || loading !== url) return;
			loading = "";
			gl.deleteTexture(gl.getParameter(gl.TEXTURE_BINDING_2D));
			gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
			texture = { url, width: image.naturalWidth, height: image.naturalHeight };
		};
		image.src = url;
	};

	const stop = () => {
		cancelAnimationFrame(frame);
		frame = 0;
		ripples = [];
		if (canvas) canvas.style.display = "none";
	};

	const place = () => {
		if (!canvas) return;
		lake = { width: scene.clientWidth, height: scene.clientHeight };
		const left = Math.max(0, Math.min(...ripples.map((ripple) => ripple.x)) - REACH);
		const top = Math.max(0, Math.min(...ripples.map((ripple) => ripple.y)) - REACH);
		const right = Math.min(lake.width, Math.max(...ripples.map((r) => r.x)) + REACH);
		const bottom = Math.min(lake.height, Math.max(...ripples.map((r) => r.y)) + REACH);
		box = {
			x: Math.floor(left),
			y: Math.floor(top),
			width: Math.ceil(right - left),
			height: Math.ceil(bottom - top),
		};
		canvas.width = Math.ceil(box.width * ratio);
		canvas.height = Math.ceil(box.height * ratio);
		canvas.style.cssText = `position:absolute;left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px;pointer-events:none`;
	};

	const draw = () => {
		if (!context) return;
		const { gl, at } = context;
		const tone = TONES[document.documentElement.classList.contains("dark") ? "dark" : "light"];
		const values = new Float32Array(MAX_RIPPLES * 4);
		for (const [index, { x, y, age, strength }] of ripples.entries()) {
			values.set([x, y, age, strength * Math.min(1, (LIFE - age) * 2)], index * 4);
		}
		gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
		// 只画波纹已经到的范围，刚落下时只有一小块
		const reach = Math.max(...ripples.map(({ age }) => age)) * SPEED + MARGIN;
		const left = Math.max(0, Math.min(...ripples.map((r) => r.x)) - box.x - reach);
		const right = Math.min(box.width, Math.max(...ripples.map((r) => r.x)) - box.x + reach);
		const top = Math.max(0, Math.min(...ripples.map((r) => r.y)) - box.y - reach);
		const bottom = Math.min(box.height, Math.max(...ripples.map((r) => r.y)) - box.y + reach);
		gl.enable(gl.SCISSOR_TEST);
		gl.scissor(
			left * ratio,
			gl.drawingBufferHeight - bottom * ratio,
			(right - left) * ratio,
			(bottom - top) * ratio,
		);
		gl.clearColor(0, 0, 0, 0);
		gl.clear(gl.COLOR_BUFFER_BIT);
		gl.uniform2f(at("origin"), box.x, box.y);
		gl.uniform1f(at("height"), gl.drawingBufferHeight);
		gl.uniform1f(at("ratio"), ratio);
		gl.uniform1i(at("image"), 0);
		gl.uniform1f(at("textured"), texture ? 1 : 0);
		if (texture) {
			const scale = Math.max(lake.width / texture.width, lake.height / texture.height);
			const width = texture.width * scale;
			gl.uniform4f(at("cover"), lake.width - width, 0, width, texture.height * scale);
		}
		gl.uniform4fv(at("ripples[0]"), values);
		gl.uniform3fv(at("light"), tone.light);
		gl.uniform3fv(at("dark"), tone.dark);
		gl.uniform2fv(at("gain"), tone.gain);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	};

	/** 画完一次后看看这台机器跟不跟得上，下一次按结果降级。 */
	const judge = (now: number) => {
		if (frames < 10 || (now - started) / frames <= SLOW_FRAME) return;
		if (ratio > 1) ratio = 1;
		else if (ratio === 1) ratio = 0.5;
		else tooSlow = true;
	};

	const step = (now: number) => {
		const elapsed = Math.min(0.05, (now - last) / 1000);
		last = now;
		frames++;
		ripples = ripples
			.map((ripple) => ({ ...ripple, age: ripple.age + elapsed }))
			.filter(({ age }) => age < LIFE);
		if (ripples.length === 0) {
			judge(now);
			stop();
			return;
		}
		draw();
		frame = requestAnimationFrame(step);
	};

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

	const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

	const prepare = () => {
		if (context !== undefined) return;
		canvas = document.createElement("canvas");
		canvas.style.display = "none";
		context = openContext(canvas);
		if (!context) return;
		canvas.addEventListener("webglcontextlost", () => {
			context = null;
			stop();
		});
		scene.append(canvas);
		loadTexture();
	};
	const idle = window.requestIdleCallback?.(() => {
		if (!reduced()) prepare();
	});

	return {
		drop(clientX, clientY, strength = 1) {
			if (reduced()) return;
			const bounds = scene.getBoundingClientRect();
			const x = clientX - bounds.left;
			const y = clientY - bounds.top;
			prepare();
			if (!context || tooSlow) {
				ring(x, y);
				return;
			}
			loadTexture();
			ripples = [...ripples, { x, y, age: 0, strength }].slice(-MAX_RIPPLES);
			place();
			if (frame) return;
			last = performance.now();
			started = last;
			frames = 0;
			frame = requestAnimationFrame(step);
		},
		dispose() {
			if (idle !== undefined) window.cancelIdleCallback(idle);
			stop();
			context?.gl.getExtension("WEBGL_lose_context")?.loseContext();
			canvas?.remove();
		},
	};
}
