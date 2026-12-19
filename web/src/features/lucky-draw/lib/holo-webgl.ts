/**
 * 高性能 WebGL2 真分层全息视差与动态视频纹理渲染引擎（零 React 重渲染，恒定高帧率）。
 *
 * 支持三种渲染管线自动切换：
 * 1) 真分层遮挡视差（uTex + uZones RGB 分区掩码 + uDistant 补洞背景层）：
 *    前景主角与远景背景产生真实的相对遮挡位移，倾斜时从角色身后露出补全后的远景，零拉伸畸变；
 * 2) 实时视频活卡纹理（MP4 / WebM）：每帧直传 <video> 帧到 GPU 纹理并叠加全息珐琅与深度视差；
 * 3) 单图智能 6 步 POM 伪深度视差：后台任意上传单张图片即可开箱即用。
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
uniform sampler2D uZones;
uniform sampler2D uDistant;
uniform float uHasLayers;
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

// 单图降级态：结合人物前景黄金区域、色彩饱和度与高光估算平滑深度场 [0=远景, 1=前景]
float estimateDepth(vec2 uv) {
  vec3 c = texture(uTex, uv).rgb;
  float maxC = max(c.r, max(c.g, c.b));
  float minC = min(c.r, min(c.g, c.b));
  float luma = dot(c, vec3(0.299, 0.587, 0.114));
  float sat = (maxC - minC) / (maxC + 0.08);

  vec2 dCenter = (uv - vec2(0.5, 0.56)) * vec2(1.45, 1.15);
  float centerWeight = smoothstep(0.95, 0.12, length(dCenter));
  float bottomPush = smoothstep(0.10, 0.88, uv.y) * 0.28;
  float detailLift = luma * 0.24 + sat * 0.22;
  return clamp(centerWeight * 0.62 + bottomPush + detailLift, 0.0, 1.0);
}

// 单图降级态：6 步 Parallax Occlusion Mapping
vec2 parallaxUv(vec2 uv, vec2 viewDir) {
  vec2 baseUv = (uv - 0.5) * 0.89 + 0.5;
  vec2 maxShift = viewDir * vec2(0.050, 0.040);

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

  float afterDiff = curDepth - curLayer;
  float beforeDiff = (curLayer + layerStep) - prevDepth;
  float weight = clamp(afterDiff / (afterDiff + beforeDiff + 0.0001), 0.0, 1.0);
  return clamp(mix(curUv, prevUv, weight), 0.002, 0.998);
}

// 实时动态飘升的柔和全息微尘与霓虹星屑
vec3 liveParticles(vec2 uv, vec2 viewDir, float t) {
  vec3 acc = vec3(0.0);
  for (int layer = 0; layer < 2; layer++) {
    float scale = layer == 0 ? 7.5 : 13.0;
    float speed = layer == 0 ? 0.16 : 0.26;
    float parallax = layer == 0 ? 0.055 : 0.09;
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
vec3 holoEnamel(vec3 ink, vec2 uv, vec2 angle, float t, float strength, float rimBoost) {
  vec2 p = uv * vec2(1.0, 1.45);
  float v = 0.76 * uv.x + 0.54 * uv.y - 0.66
          + 0.95 * angle.x - 0.48 * angle.y
          + 0.08 * sin(t * 1.15);

  vec3 opal = 0.54 + 0.46 * cos(vec3(0.0, 4.19, 2.09) + v * 9.2 + uv.y * 2.4);

  float band = gauss(v * 3.6);
  float razor = gauss((v - 0.11) * 26.0);
  float prism = gauss((v + 0.46) * 5.8);

  vec2 grid = rot2(0.48) * p * 36.0;
  vec2 tile = floor(grid);
  float seed = hash21(tile);
  vec2 loc = fract(grid) - 0.18 - 0.64 * vec2(hash21(tile + 19.1), hash21(tile - 7.3));
  float fleck = (1.0 - smoothstep(0.024, 0.075, length(loc))) * step(0.52, seed);
  float shine = gauss((v + 0.42 * (seed - 0.5)) * 7.5);
  float glint = (seed > 0.84 ? starBurst(loc * 3.8) : 0.0) * shine;

  float tiltBoost = 0.42 + 0.78 * clamp(length(angle), 0.0, 1.0);
  float light = 0.018 + 0.12 * band + 0.045 * razor + 0.14 * prism + rimBoost * 0.16;
  float fx = light + 0.55 * fleck * (0.14 + shine) + glint * 0.85;

  return ink
    + strength * tiltBoost * (0.14 + 0.86 * opal) * fx * (1.0 - ink * 0.68)
    + 0.055 * strength * tiltBoost * band;
}

void main() {
  vec2 idleBreath = vec2(sin(uTime * 0.85), cos(uTime * 0.65)) * 0.06;
  vec2 viewDir = uAngle + idleBreath;
  vec3 color;
  float rimBoost = 0.0;

  if (uHasLayers > 0.5) {
    // 真双层遮挡视差：远景向视线反方向深退，前景主角随视角浮前并露出补洞背景
    vec2 baseUv = (vUv - 0.5) * 0.90 + 0.5;
    vec2 uvFar = clamp(baseUv - viewDir * vec2(0.032, 0.024), 0.003, 0.997);
    vec2 uvFg = clamp(baseUv + viewDir * vec2(0.024, 0.018), 0.003, 0.997);

    vec3 farColor = texture(uDistant, uvFar).rgb;
    vec3 zonesFg = texture(uZones, uvFg).rgb;
    float fgMask = smoothstep(0.14, 0.84, zonesFg.r);

    // 极轻微色散仅作用于倾斜边缘，增添玻璃全息层次
    float ca = 0.0018 * length(uAngle);
    vec3 fgColor = vec3(
      texture(uTex, clamp(uvFg + vec2(ca, 0.0), 0.003, 0.997)).r,
      texture(uTex, uvFg).g,
      texture(uTex, clamp(uvFg - vec2(ca, 0.0), 0.003, 0.997)).b
    );

    // 在角色与远景交界处叠加微弱景深接触阴影，大幅增强立体悬浮感
    float shadowMask = smoothstep(0.18, 0.80, texture(uZones, clamp(uvFg - viewDir * vec2(0.016, 0.012), 0.003, 0.997)).r);
    farColor *= mix(1.0, 0.82, shadowMask * (1.0 - fgMask));

    color = mix(farColor, fgColor, fgMask);
    rimBoost = zonesFg.g * clamp(length(viewDir), 0.0, 1.0);
  } else {
    vec2 uv = parallaxUv(vUv, viewDir);
    float ca = 0.0022 * length(uAngle);
    float r = texture(uTex, clamp(uv + vec2(ca, 0.0), 0.002, 0.998)).r;
    float g = texture(uTex, uv).g;
    float b = texture(uTex, clamp(uv - vec2(ca, 0.0), 0.002, 0.998)).b;
    color = vec3(r, g, b);
  }

  color += liveParticles(vUv, viewDir, uTime) * (0.52 + 0.48 * uFoilStrength);
  color = holoEnamel(color, vUv, viewDir, uTime, uFoilStrength, rimBoost);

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

function createPlaceholderTexture(
	gl: WebGL2RenderingContext,
	rgba: [number, number, number, number],
) {
	const tex = gl.createTexture();
	if (!tex) return null;
	gl.bindTexture(gl.TEXTURE_2D, tex);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	gl.texImage2D(
		gl.TEXTURE_2D,
		0,
		gl.RGBA,
		1,
		1,
		0,
		gl.RGBA,
		gl.UNSIGNED_BYTE,
		new Uint8Array(rgba),
	);
	return tex;
}

export interface HoloLayerSources {
	imageUrl: string;
	zonesUrl?: string;
	distantUrl?: string;
}

export interface HoloRendererHandle {
	/** 更新单图纹理（无分层数据时使用 6 步 POM 伪深度）。 */
	setImage: (url: string) => void;
	/** 更新完整分层纹理（art + 可选 zones + distant）；分层图就绪后自动切入真遮挡视差。 */
	setLayers: (sources: HoloLayerSources) => void;
	/** 绑定实时 `<video>` 活卡源（传入 null 切回静态/分层图片模式）。 */
	setVideo: (video: HTMLVideoElement | null) => void;
	/** 渲染单帧（由外层弹簧物理 rAF 循环驱动，零 React 状态开销）。 */
	render: (angleX: number, angleY: number, timeSec: number, foilStrength: number) => void;
	/** 调整画布渲染分辨率。 */
	resize: (width: number, height: number) => void;
	/** 释放 WebGL 资源，防止 GPU 内存泄漏。 */
	dispose: () => void;
}

/**
 * 为指定 `<canvas>` 创建 WebGL2 真分层全息视差渲染器；
 * 若运行环境不支持 WebGL2（如 jsdom 单测），返回 null 以便调用方无缝回退到 `<img>`/`<video>`。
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

	const vao = gl.createVertexArray();
	gl.bindVertexArray(vao);

	gl.activeTexture(gl.TEXTURE0);
	const texArt = createPlaceholderTexture(gl, [18, 26, 34, 255]);
	gl.activeTexture(gl.TEXTURE1);
	const texZones = createPlaceholderTexture(gl, [0, 0, 0, 255]);
	gl.activeTexture(gl.TEXTURE2);
	const texDistant = createPlaceholderTexture(gl, [18, 26, 34, 255]);
	if (!texArt || !texZones || !texDistant) {
		if (texArt) gl.deleteTexture(texArt);
		if (texZones) gl.deleteTexture(texZones);
		if (texDistant) gl.deleteTexture(texDistant);
		gl.deleteVertexArray(vao);
		gl.deleteProgram(program);
		return null;
	}

	const uTexLoc = gl.getUniformLocation(program, "uTex");
	const uZonesLoc = gl.getUniformLocation(program, "uZones");
	const uDistantLoc = gl.getUniformLocation(program, "uDistant");
	const uHasLayersLoc = gl.getUniformLocation(program, "uHasLayers");
	const uAngleLoc = gl.getUniformLocation(program, "uAngle");
	const uTimeLoc = gl.getUniformLocation(program, "uTime");
	const uFoilLoc = gl.getUniformLocation(program, "uFoilStrength");

	let disposed = false;
	let loadEpoch = 0;
	let hasArt = false;
	let hasZones = false;
	let hasDistant = false;
	let activeVideo: HTMLVideoElement | null = null;
	let currentKey = "";

	const loadTextureImage = (
		url: string,
		unit: number,
		targetTex: WebGLTexture,
		epoch: number,
		onReady: (ok: boolean) => void,
	) => {
		const img = new Image();
		if (/^https?:\/\//i.test(url) && !url.startsWith(window.location.origin)) {
			img.crossOrigin = "anonymous";
		}
		img.onload = () => {
			if (disposed || epoch !== loadEpoch || !gl) return;
			try {
				gl.activeTexture(unit);
				gl.bindTexture(gl.TEXTURE_2D, targetTex);
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
				onReady(true);
			} catch {
				onReady(false);
			}
		};
		img.onerror = () => {
			if (disposed || epoch !== loadEpoch) return;
			onReady(false);
		};
		img.src = url;
	};

	const setLayers = ({ imageUrl, zonesUrl, distantUrl }: HoloLayerSources) => {
		if (!imageUrl || disposed) return;
		const key = `${imageUrl}|${zonesUrl ?? ""}|${distantUrl ?? ""}`;
		if (key === currentKey && !activeVideo) return;
		currentKey = key;
		activeVideo = null;
		loadEpoch += 1;
		const epoch = loadEpoch;
		hasArt = false;
		hasZones = false;
		hasDistant = false;

		if (!gl) return;
		loadTextureImage(imageUrl, gl.TEXTURE0, texArt, epoch, (ok) => {
			hasArt = ok;
		});
		if (zonesUrl && distantUrl) {
			loadTextureImage(zonesUrl, gl.TEXTURE1, texZones, epoch, (ok) => {
				hasZones = ok;
			});
			loadTextureImage(distantUrl, gl.TEXTURE2, texDistant, epoch, (ok) => {
				hasDistant = ok;
			});
		}
	};

	const setImage = (url: string) => {
		setLayers({ imageUrl: url });
	};

	const setVideo = (video: HTMLVideoElement | null) => {
		if (disposed) return;
		activeVideo = video;
		if (video) {
			hasZones = false;
			hasDistant = false;
		}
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
		if (disposed || !gl) return;

		let readyToDraw = hasArt;
		if (activeVideo) {
			if (activeVideo.readyState >= 2 && activeVideo.videoWidth > 0) {
				try {
					gl.activeTexture(gl.TEXTURE0);
					gl.bindTexture(gl.TEXTURE_2D, texArt);
					gl.texImage2D(
						gl.TEXTURE_2D,
						0,
						gl.RGBA,
						gl.RGBA,
						gl.UNSIGNED_BYTE,
						activeVideo,
					);
					readyToDraw = true;
				} catch {
					readyToDraw = false;
				}
			} else {
				readyToDraw = false;
			}
		}
		if (!readyToDraw) return;

		const useLayered = !activeVideo && hasArt && hasZones && hasDistant;

		gl.bindVertexArray(vao);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, texArt);
		gl.uniform1i(uTexLoc, 0);

		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, texZones);
		gl.uniform1i(uZonesLoc, 1);

		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, texDistant);
		gl.uniform1i(uDistantLoc, 2);

		gl.uniform1f(uHasLayersLoc, useLayered ? 1.0 : 0.0);
		gl.uniform2f(uAngleLoc, angleX, angleY);
		gl.uniform1f(uTimeLoc, timeSec);
		gl.uniform1f(uFoilLoc, foilStrength);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	};

	const dispose = () => {
		disposed = true;
		activeVideo = null;
		if (!gl) return;
		gl.deleteTexture(texArt);
		gl.deleteTexture(texZones);
		gl.deleteTexture(texDistant);
		gl.deleteVertexArray(vao);
		gl.deleteProgram(program);
		gl = null;
	};

	return { setImage, setLayers, setVideo, render, resize, dispose };
}
