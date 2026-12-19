/**
 * 高性能 WebGL2 全息深度视差渲染引擎（零 React 重渲染，恒定高帧率）。
 *
 * 对任意卡面插画（内置 AI 娘或用户后台自定义上传图片）在 GPU 中实时执行：
 * 1) 6 步光线步进伪深度视差（Parallax Occlusion Mapping），主体浮前、背景深陷；
 * 2) 微米级全息珐琅星尘亮片与蛋白石虹彩偏移（随倾角闪烁迸发星芒）；
 * 3) 持续动态飘升的霓虹微粒与柔和能量扫光，静态悬停时卡面依然灵动鲜活。
 */

const VERT_SRC = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = vec2(p.x, 1.0 - p.y);
  gl_Position = vec4(2.0 * p - 1.0, 0.0, 1.0);
}`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTex;
uniform vec2 uAngle;
uniform float uTime;
uniform float uFoilStrength;

float gauss(float t) {
  return exp(-t * t);
}

float hash21(vec2 p) {
  vec3 v = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
  v += dot(v, v.yzx + 33.33);
  return fract((v.x + v.y) * v.z);
}

mat2 rot2(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float starBurst(vec2 v) {
  vec2 a = abs(v);
  return 0.82 * exp(-a.x * 1.4 - a.y * 16.0)
       + 0.65 * exp(-a.x * 16.0 - a.y * 1.1)
       + 0.30 * exp(-dot(v, v));
}

// 结合人物前景黄金区域、色彩饱和度与高光对比度估算平滑连续的深度场 [0=远景, 1=前景主体]
float estimateDepth(vec2 uv) {
  vec3 c = texture(uTex, uv).rgb;
  float maxC = max(c.r, max(c.g, c.b));
  float minC = min(c.r, min(c.g, c.b));
  float luma = dot(c, vec3(0.299, 0.587, 0.114));
  float sat = (maxC - minC) / (maxC + 0.08);

  // 人物肖像与前景主体通常集中在水平中央与中下部，四周顶部偏远景天空/背景
  vec2 dCenter = (uv - vec2(0.5, 0.56)) * vec2(1.45, 1.15);
  float centerWeight = smoothstep(0.95, 0.12, length(dCenter));
  float bottomPush = smoothstep(0.10, 0.88, uv.y) * 0.28;

  // 高亮能量与高饱和前景笔触略微向前突出
  float detailLift = luma * 0.24 + sat * 0.22;
  return clamp(centerWeight * 0.62 + bottomPush + detailLift, 0.0, 1.0);
}

// 6 步 Parallax Occlusion Mapping：沿视线方向真实透视偏移采样
vec2 parallaxUv(vec2 uv, vec2 viewDir) {
  // 留出 8% 内部安全视窗，大角度倾斜也不露出贴图边缘
  vec2 baseUv = (uv - 0.5) * 0.89 + 0.5;
  vec2 maxShift = viewDir * vec2(0.052, 0.044);

  const int STEPS = 6;
  float layerStep = 1.0 / float(STEPS);
  float curLayer = 1.0;
  vec2 curUv = baseUv - maxShift * 0.5;
  vec2 deltaUv = maxShift * layerStep;

  float prevDepth = estimateDepth(clamp(curUv, 0.002, 0.998));
  float curDepth = prevDepth;
  vec2 prevUv = curUv;

  for (int i = 0; i < STEPS; i++) {
    if (curDepth >= curLayer) break;
    prevUv = curUv;
    prevDepth = curDepth;
    curUv += deltaUv;
    curLayer -= layerStep;
    curDepth = estimateDepth(clamp(curUv, 0.002, 0.998));
  }

  // 在交点前后两层线性插值消除阶梯感
  float afterDiff = curDepth - curLayer;
  float beforeDiff = (curLayer + layerStep) - prevDepth;
  float weight = clamp(afterDiff / (afterDiff + beforeDiff + 0.0001), 0.0, 1.0);
  return clamp(mix(curUv, prevUv, weight), 0.002, 0.998);
}

// 实时动态飘升的柔和全息微尘与霓虹光点（让静态卡片活起来）
vec3 liveParticles(vec2 uv, vec2 viewDir, float t) {
  vec3 acc = vec3(0.0);
  for (int layer = 0; layer < 2; layer++) {
    float scale = layer == 0 ? 7.5 : 13.0;
    float speed = layer == 0 ? 0.16 : 0.26;
    float parallax = layer == 0 ? 0.055 : 0.085;
    vec2 p = uv + viewDir * parallax;
    p.y += t * speed;
    p.x += sin(t * 0.7 + uv.y * 4.0 + float(layer) * 2.0) * 0.025;

    vec2 g = p * vec2(scale, scale * 1.45);
    vec2 cell = floor(g);
    vec2 f = fract(g);
    float rnd = hash21(cell + float(layer) * 37.0);
    if (rnd > 0.62) {
      vec2 pos = vec2(
        0.2 + 0.6 * hash21(cell + 13.7),
        0.2 + 0.6 * hash21(cell + 71.3)
      );
      float d = length(f - pos);
      float pulse = 0.55 + 0.45 * sin(t * (2.2 + rnd * 3.0) + rnd * 19.0);
      float glow = smoothstep(0.22, 0.0, d) * pulse;
      vec3 tint = mix(vec3(0.32, 0.96, 0.92), vec3(1.0, 0.34, 0.68), fract(rnd * 7.3));
      acc += tint * glow * (layer == 0 ? 0.36 : 0.24);
    }
  }
  return acc;
}

// 微米级全息珐琅星尘 + 蛋白石彩虹移色高光
vec3 holoEnamel(vec3 ink, vec2 uv, vec2 angle, float t, float strength) {
  vec2 p = uv * vec2(1.0, 1.45);
  float v = 0.76 * uv.x + 0.54 * uv.y - 0.66
          + 0.95 * angle.x - 0.48 * angle.y
          + 0.08 * sin(t * 1.15);

  vec3 opal = 0.54 + 0.46 * cos(vec3(0.0, 4.19, 2.09) + v * 9.2 + uv.y * 2.4);

  // 主斜向镜面高光带 + 细锐折射线
  float band = gauss(v * 3.6);
  float razor = gauss((v - 0.11) * 26.0);
  float prism = gauss((v + 0.46) * 5.8);

  // 微米级旋转闪粉网格
  vec2 grid = rot2(0.48) * p * 36.0;
  vec2 tile = floor(grid);
  float seed = hash21(tile);
  vec2 loc = fract(grid) - 0.18 - 0.64 * vec2(hash21(tile + 19.1), hash21(tile - 7.3));
  float fleck = (1.0 - smoothstep(0.024, 0.075, length(loc))) * step(0.52, seed);
  float shine = gauss((v + 0.42 * (seed - 0.5)) * 7.5);
  float glint = (seed > 0.84 ? starBurst(loc * 3.8) : 0.0) * shine;

  // 静止时也有柔和的周期扫光，倾斜时大幅增强
  float tiltBoost = 0.42 + 0.78 * clamp(length(angle), 0.0, 1.0);
  float light = 0.018 + 0.12 * band + 0.045 * razor + 0.14 * prism;
  float fx = light + 0.55 * fleck * (0.14 + shine) + glint * 0.85;

  return ink
    + strength * tiltBoost * (0.14 + 0.86 * opal) * fx * (1.0 - ink * 0.68)
    + 0.055 * strength * tiltBoost * band;
}

void main() {
  // 轻微自动呼吸微摆 + 指针真实倾斜角叠加
  vec2 idleBreath = vec2(sin(uTime * 0.85), cos(uTime * 0.65)) * 0.06;
  vec2 viewDir = uAngle + idleBreath;

  vec2 uv = parallaxUv(vUv, viewDir);

  // 极轻微色散边缘强化全息立体感（随倾斜角增强）
  float ca = 0.0022 * length(uAngle);
  float r = texture(uTex, clamp(uv + vec2(ca, 0.0), 0.002, 0.998)).r;
  float g = texture(uTex, uv).g;
  float b = texture(uTex, clamp(uv - vec2(ca, 0.0), 0.002, 0.998)).b;
  vec3 color = vec3(r, g, b);

  // 叠加动态飘升星尘微粒
  color += liveParticles(vUv, viewDir, uTime) * (0.55 + 0.45 * uFoilStrength);

  // 叠加微米级全息珐琅光泽
  color = holoEnamel(color, vUv, viewDir, uTime, uFoilStrength);

  // 柔和暗角增强画框纵深
  float vig = smoothstep(0.95, 0.35, length((vUv - 0.5) * vec2(1.15, 1.05)));
  color *= mix(0.86, 1.02, vig);

  fragColor = vec4(color, 1.0);
}`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
	const shader = gl.createShader(type);
	if (!shader) return null;
	gl.shaderSource(shader, src);
	gl.compileShader(shader);
	if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
		gl.deleteShader(shader);
		return null;
	}
	return shader;
}

export interface HoloRendererHandle {
	/** 更新纹理图片地址；加载完成后立即替换 GPU 纹理。 */
	setImage: (url: string) => void;
	/** 渲染单帧（由外层弹簧物理 rAF 循环驱动，零 React 状态开销）。 */
	render: (angleX: number, angleY: number, timeSec: number, foilStrength: number) => void;
	/** 调整画布渲染分辨率。 */
	resize: (width: number, height: number) => void;
	/** 释放 WebGL 资源，防止 GPU 内存泄漏。 */
	dispose: () => void;
}

/**
 * 为指定 `<canvas>` 创建 WebGL2 全息深度视差渲染器；
 * 若运行环境不支持 WebGL2（如 jsdom 单测或老旧环境），返回 null 以便调用方无缝回退到 `<img>`。
 */
export function createHoloWebGLRenderer(canvas: HTMLCanvasElement): HoloRendererHandle | null {
	let gl: WebGL2RenderingContext | null = null;
	try {
		gl = canvas.getContext("webgl2", {
			alpha: false,
			antialias: false,
			depth: false,
			stencil: false,
			powerPreference: "high-performance",
			preserveDrawingBuffer: false,
		});
	} catch {
		return null;
	}
	if (!gl) return null;

	const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
	const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
	if (!vs || !fs) {
		if (vs) gl.deleteShader(vs);
		if (fs) gl.deleteShader(fs);
		return null;
	}

	const program = gl.createProgram();
	if (!program) {
		gl.deleteShader(vs);
		gl.deleteShader(fs);
		return null;
	}
	gl.attachShader(program, vs);
	gl.attachShader(program, fs);
	gl.linkProgram(program);
	gl.deleteShader(vs);
	gl.deleteShader(fs);

	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
		gl.deleteProgram(program);
		return null;
	}

	// biome-ignore lint/correctness/useHookAtTopLevel: WebGLRenderingContext.useProgram 不是 React Hook
	gl.useProgram(program);

	const texture = gl.createTexture();
	if (!texture) {
		gl.deleteProgram(program);
		return null;
	}

	const vao = gl.createVertexArray();
	gl.bindVertexArray(vao);

	gl.activeTexture(gl.TEXTURE0);
	gl.bindTexture(gl.TEXTURE_2D, texture);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	// 1x1 占位像素避免图片未解码前产生 WebGL 警告
	gl.texImage2D(
		gl.TEXTURE_2D,
		0,
		gl.RGBA,
		1,
		1,
		0,
		gl.RGBA,
		gl.UNSIGNED_BYTE,
		new Uint8Array([18, 26, 34, 255]),
	);

	const uTexLoc = gl.getUniformLocation(program, "uTex");
	const uAngleLoc = gl.getUniformLocation(program, "uAngle");
	const uTimeLoc = gl.getUniformLocation(program, "uTime");
	const uFoilLoc = gl.getUniformLocation(program, "uFoilStrength");

	let disposed = false;
	let hasImage = false;
	let currentUrl = "";

	const setImage = (url: string) => {
		if (!url || url === currentUrl || disposed) return;
		currentUrl = url;
		const img = new Image();
		if (/^https?:\/\//i.test(url) && !url.startsWith(window.location.origin)) {
			img.crossOrigin = "anonymous";
		}
		img.onload = () => {
			if (disposed || currentUrl !== url || !gl) return;
			try {
				gl.activeTexture(gl.TEXTURE0);
				gl.bindTexture(gl.TEXTURE_2D, texture);
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
				hasImage = true;
			} catch {
				// 跨域无 CORS 头的外部图无法上传到 WebGL 纹理，保持安全降级
				hasImage = false;
			}
		};
		img.src = url;
	};

	const resize = (width: number, height: number) => {
		if (disposed || !gl) return;
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		const pw = Math.max(1, Math.round(width * dpr));
		const ph = Math.max(1, Math.round(height * dpr));
		if (canvas.width !== pw || canvas.height !== ph) {
			canvas.width = pw;
			canvas.height = ph;
		}
		gl.viewport(0, 0, canvas.width, canvas.height);
	};

	const render = (angleX: number, angleY: number, timeSec: number, foilStrength: number) => {
		if (disposed || !gl || !hasImage) return;
		gl.bindVertexArray(vao);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.uniform1i(uTexLoc, 0);
		gl.uniform2f(uAngleLoc, angleX, angleY);
		gl.uniform1f(uTimeLoc, timeSec);
		gl.uniform1f(uFoilLoc, foilStrength);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	};

	const dispose = () => {
		disposed = true;
		if (!gl) return;
		gl.deleteTexture(texture);
		gl.deleteVertexArray(vao);
		gl.deleteProgram(program);
		gl = null;
	};

	return { setImage, render, resize, dispose };
}
