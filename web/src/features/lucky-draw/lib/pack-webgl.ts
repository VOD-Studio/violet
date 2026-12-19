/**
 * 零外部依赖 WebGL2 3D 鼓胀铝箔卡包物理渲染引擎（120fps，原生深度缓冲 + 影棚五点柔光箱 PBR）。
 *
 * 真实还原潮玩铝箔盲包的全部物理层次：
 * 1) 鼓胀枕形铝箔袋身（42×44 双面网格）：顶底锯齿热压封边、两侧收紧立体折痕、按压袋肚回弹、撕口泄气；
 * 2) 物理撕拉条（42×8 网格）：拉扯张力波纹 → 断裂回弹 → 3D 螺旋卷曲露出褶皱银色内壁 → 脱离旋转抛飞；
 * 3) 撕裂后的银色铝箔开口（mouthGape）：不规则锯齿撕口自然外翻张开，内壁闪耀褶皱金属银箔光泽；
 * 4) 袋内 7 层彩虹金属厚边圆角卡堆：撕开后从银色开口半探出，支持向上手拉抽出卡堆同时袋身滑落出画。
 */

export type PackBeat = "sealed" | "tearing" | "mouth" | "extracting" | "done";

export interface PackSimSnapshot {
	beat: PackBeat;
	tearProgress: number;
	cardExtract: number;
	stripDetached: boolean;
}

export interface PackWebGLCallbacks {
	onBeatChange?: (beat: PackBeat) => void;
	onRipYield?: () => void;
	onStripDetach?: () => void;
	onCardSlide?: () => void;
	onExtracted?: () => void;
}

// 卡包世界坐标比例（与实拍标准潮玩铝箔包一致）
const PACK_W = 2.14;
const PACK_H = 3.46;
const TEAR_V = 0.885;
const TEAR_Y = (TEAR_V - 0.5) * PACK_H;
const STRIP_H = (1 - TEAR_V) * PACK_H;
const STRIP_CY = TEAR_Y + STRIP_H * 0.5;
const COLS = 42;
const BODY_ROWS = 44;
const STRIP_ROWS = 8;
const COL_DX = PACK_W / COLS;

const CARD_W = 1.84;
const CARD_H = 2.58;
const CARD_CORNER = 0.105;
const CARD_STACK_COUNT = 9;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (e0: number, e1: number, x: number) => {
	const t = clamp((x - e0) / (e1 - e0), 0, 1);
	return t * t * (3 - 2 * t);
};

// 不规则锯齿撕裂轮廓（袋身上沿与撕拉条下沿严丝合缝咬合）
const JAGGED_TEAR = new Float32Array(COLS + 1);
for (let c = 0; c <= COLS; c++) {
	const u = c / COLS;
	const wave =
		Math.sin(c * 1.9 + 0.4) * 0.013 + Math.sin(c * 4.3) * 0.008 + Math.cos(c * 7.1) * 0.005;
	JAGGED_TEAR[c] = wave * Math.sin(u * Math.PI);
}

// 鼓胀铝箔枕形厚度函数
function pillowZ(u: number, v: number, airPressure: number): number {
	const sx = Math.sin(clamp(u, 0, 1) * Math.PI);
	const dome = sx ** 0.38;
	const vPinch = smoothstep(0.055, 0.11, v) * smoothstep(TEAR_V + 0.015, TEAR_V - 0.065, v);
	const uInner = smoothstep(0.04, 0.085, u) * smoothstep(0.96, 0.915, u);
	const vInner = smoothstep(0.068, 0.115, v) * smoothstep(TEAR_V - 0.01, TEAR_V - 0.055, v);
	return (0.145 * dome * vPinch + uInner * vInner * 0.072) * airPressure + 0.008;
}

// 4x4 列主序矩阵运算工具
function mat4Perspective(fovRad: number, aspect: number, near: number, far: number): Float32Array {
	const f = 1 / Math.tan(fovRad * 0.5);
	const nf = 1 / (near - far);
	return new Float32Array([
		f / aspect,
		0,
		0,
		0,
		0,
		f,
		0,
		0,
		0,
		0,
		(far + near) * nf,
		-1,
		0,
		0,
		2 * far * near * nf,
		0,
	]);
}

function mat4Mul(a: Float32Array, b: Float32Array): Float32Array {
	const out = new Float32Array(16);
	for (let col = 0; col < 4; col++) {
		const b0 = b[col * 4];
		const b1 = b[col * 4 + 1];
		const b2 = b[col * 4 + 2];
		const b3 = b[col * 4 + 3];
		out[col * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
		out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
		out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
		out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
	}
	return out;
}

function mat4TRS(
	tx: number,
	ty: number,
	tz: number,
	rx: number,
	ry: number,
	rz: number,
	scale: number,
): Float32Array {
	const cx = Math.cos(rx);
	const sx = Math.sin(rx);
	const cy = Math.cos(ry);
	const sy = Math.sin(ry);
	const cz = Math.cos(rz);
	const sz = Math.sin(rz);

	// XYZ Euler rotation * uniform scale + translation
	const m00 = cy * cz;
	const m01 = -cy * sz;
	const m02 = sy;
	const m10 = sx * sy * cz + cx * sz;
	const m11 = -sx * sy * sz + cx * cz;
	const m12 = -sx * cy;
	const m20 = -cx * sy * cz + sx * sz;
	const m21 = cx * sy * sz + sx * cz;
	const m22 = cx * cy;

	return new Float32Array([
		m00 * scale,
		m10 * scale,
		m20 * scale,
		0,
		m01 * scale,
		m11 * scale,
		m21 * scale,
		0,
		m02 * scale,
		m12 * scale,
		m22 * scale,
		0,
		tx,
		ty,
		tz,
		1,
	]);
}

function mat4Translate(tx: number, ty: number, tz: number): Float32Array {
	return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, tx, ty, tz, 1]);
}

function mat4LookAt(
	eyeX: number,
	eyeY: number,
	eyeZ: number,
	targetX: number,
	targetY: number,
	targetZ: number,
): Float32Array {
	let zx = eyeX - targetX;
	let zy = eyeY - targetY;
	let zz = eyeZ - targetZ;
	const zLen = Math.hypot(zx, zy, zz) || 1;
	zx /= zLen;
	zy /= zLen;
	zz /= zLen;

	let xx = zz;
	let xy = 0;
	let xz = -zx;
	const xLen = Math.hypot(xx, xy, xz) || 1;
	xx /= xLen;
	xy /= xLen;
	xz /= xLen;

	const yx = zy * xz - zz * xy;
	const yy = zz * xx - zx * xz;
	const yz = zx * xy - zy * xx;

	return new Float32Array([
		xx,
		yx,
		zx,
		0,
		xy,
		yy,
		zy,
		0,
		xz,
		yz,
		zz,
		0,
		-(xx * eyeX + xy * eyeY + xz * eyeZ),
		-(yx * eyeX + yy * eyeY + yz * eyeZ),
		-(zx * eyeX + zy * eyeY + zz * eyeZ),
		1,
	]);
}

// —— 铝箔袋身 PBR 着色器（含影棚 5 盏柔光箱高光 + 外壁光泽塑膜 + 内壁褶皱金属银箔） ——
const FOIL_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec2 aUv;

uniform mat4 uProj;
uniform mat4 uView;
uniform mat4 uModel;

out vec3 vWorldPos;
out vec3 vWorldNorm;
out vec2 vUv;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vWorldNorm = normalize(mat3(uModel) * aNorm);
  vUv = aUv;
  gl_Position = uProj * uView * wp;
}`;

const FOIL_FRAG = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNorm;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uCoverTex;
uniform sampler2D uOuterNorm;
uniform sampler2D uCrinkleNorm;
uniform vec3 uCamPos;
uniform float uOpacity;
uniform int uMode; // 0 = 铝箔正面/外表面（背面为褶皱银箔），1 = 袋身背面外侧，2 = 袋身背面内侧（褶皱银箔）

// 影棚 5 盏柔光箱解析环境贴图：产生极其真实的铝箔边缘锐利长条高光与肩部鼓包反光
vec3 studioEnv(vec3 R, float rough) {
  vec3 dir = normalize(R);
  float sharpness = mix(52.0, 5.5, rough);

  // 基础影棚柔和漫反射环境
  vec3 base = mix(vec3(0.30, 0.32, 0.36), vec3(0.62, 0.65, 0.70), dir.y * 0.5 + 0.5);

  // 1) 顶部宽阔暖白主柔光箱
  float topBox = pow(max(0.0, dot(dir, normalize(vec3(-0.22, 0.72, 0.64)))), sharpness * 0.55);
  // 2) 左侧竖长高反差冷白轮廓灯（形成铝箔左肩标志性塑料亮带）
  float leftStrip = pow(max(0.0, dot(dir, normalize(vec3(-0.78, 0.22, 0.58)))), sharpness * 1.15);
  // 3) 右侧竖长白光轮廓灯（形成铝箔右肩标志性反光带）
  float rightStrip = pow(max(0.0, dot(dir, normalize(vec3(0.76, 0.16, 0.62)))), sharpness * 1.25);
  // 4) 正面柔和补光柔光箱
  float frontSoft = pow(max(0.0, dot(dir, normalize(vec3(-0.12, 0.18, 0.97)))), sharpness * 0.42);
  // 5) 底部轻微反射光
  float bottomBounce = pow(max(0.0, dot(dir, normalize(vec3(0.10, -0.58, 0.80)))), sharpness * 0.35);

  return base
    + vec3(1.00, 0.99, 0.96) * topBox * 2.15
    + vec3(0.92, 0.96, 1.00) * leftStrip * 3.10
    + vec3(0.98, 0.99, 1.00) * rightStrip * 2.85
    + vec3(1.00, 0.98, 0.96) * frontSoft * 0.95
    + vec3(0.90, 0.92, 0.98) * bottomBounce * 0.55;
}

vec3 perturbNormal(vec3 N, vec3 mapN, float strength) {
  vec3 up = abs(N.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 T = normalize(cross(up, N));
  vec3 B = cross(N, T);
  vec3 t = mapN * 2.0 - 1.0;
  return normalize(N + (T * t.x + B * t.y) * strength);
}

void main() {
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 geoN = normalize(vWorldNorm);
  bool front = gl_FrontFacing;
  if (!front) geoN = -geoN;

  bool isSilverInner = (uMode == 0 && !front) || (uMode == 2);

  if (isSilverInner) {
    // 丝缎金属质感褶皱铝箔内壁（明亮清透的银灰铝箔，与实拍银口一致）
    vec3 crinkle = texture(uCrinkleNorm, vUv * vec2(1.4, 2.0)).rgb;
    vec3 N = perturbNormal(geoN, crinkle, 0.52);
    vec3 R = reflect(-V, N);
    float NoV = max(0.001, dot(N, V));
    vec3 env = studioEnv(R, 0.26);
    vec3 envDiff = studioEnv(N, 0.85);
    float fresnel = 0.65 + 0.35 * pow(1.0 - NoV, 3.2);
    float cavity = mix(0.68, 1.0, smoothstep(0.50, 0.885, vUv.y));
    vec3 silver = vec3(0.88, 0.91, 0.96);
    vec3 col = (silver * envDiff * 0.24 + silver * env * fresnel * 0.88) * cavity;
    col = col / (col + vec3(0.72)) * 1.18;
    fragColor = vec4(col, uOpacity);
    return;
  }

  // 外层印刷铝箔塑膜（封面图案 + 顶底热压纹路 + 高光清漆层）
  vec3 outerMap = texture(uOuterNorm, vec2(vUv.x, 1.0 - vUv.y)).rgb;
  vec3 N = perturbNormal(geoN, outerMap, 0.72);
  vec3 R = reflect(-V, N);
  float NoV = max(0.001, dot(N, V));

  vec3 albedo;
  float metalness;
  float roughness;
  if (uMode == 1) {
    albedo = vec3(0.88, 0.89, 0.92);
    metalness = 0.25;
    roughness = 0.28;
  } else {
    albedo = texture(uCoverTex, vec2(vUv.x, 1.0 - vUv.y)).rgb;
    bool inCrimp = vUv.y > 0.955 || vUv.y < 0.055;
    bool inBand = (vUv.y > 0.882 && vUv.y <= 0.955) || (vUv.y >= 0.055 && vUv.y < 0.085);
    metalness = inCrimp ? 0.82 : inBand ? 0.32 : 0.16;
    roughness = inCrimp ? 0.20 : 0.22;
  }

  vec3 L1 = normalize(vec3(-0.30, 0.55, 0.78));
  vec3 L2 = normalize(vec3(0.65, 0.32, 0.68));
  float diff1 = max(0.0, dot(N, L1));
  float diff2 = max(0.0, dot(N, L2));

  vec3 diffuse = albedo * (1.0 - metalness * 0.72) * (0.48 + diff1 * 0.52 + diff2 * 0.24);
  vec3 F0 = mix(vec3(0.045), albedo, metalness);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - NoV, 5.0);
  vec3 spec = studioEnv(R, roughness) * F * mix(0.62, 1.05, metalness);

  // 透明塑膜清漆层（赋予鼓包表面极其真实的塑料反光折痕与肩部亮带）
  float ccFresnel = 0.08 + 0.92 * pow(1.0 - NoV, 3.6);
  vec3 clearcoat = studioEnv(R, 0.09) * ccFresnel * 0.72;

  // 轻微主灯高光点
  vec3 H1 = normalize(L1 + V);
  float blinn = pow(max(0.0, dot(N, H1)), 52.0) * 0.28;

  vec3 color = diffuse + spec + clearcoat + vec3(blinn);
  // 轻柔和 ACES 近似色调映射，保留色彩鲜活不发灰
  color = (color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14);
  fragColor = vec4(clamp(color, 0.0, 1.0), uOpacity);
}`;

// —— 袋内立体圆角卡堆着色器（正面插画 + 彩虹全息厚边，完美复刻撕开袋口探出的彩虹叠层卡边） ——
const CARD_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec2 aUv;

uniform mat4 uProj;
uniform mat4 uView;
uniform mat4 uModel;

out vec3 vWorldNorm;
out vec2 vUv;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldNorm = normalize(mat3(uModel) * aNorm);
  vUv = aUv;
  gl_Position = uProj * uView * wp;
}`;

const CARD_FRAG = `#version 300 es
precision highp float;

in vec3 vWorldNorm;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uCardTex;
uniform vec2 uAngle;
uniform float uCardIdx;
uniform float uIsEdge;
uniform float uOpacity;

void main() {
  float v = vUv.x * 1.15 + vUv.y * 0.45 + uAngle.x * 0.85 - uAngle.y * 0.25 + uCardIdx * 0.14;
  vec3 iridescence = 0.56 + 0.44 * cos(vec3(0.4, 2.9, 5.1) + v * 7.8);

  if (uIsEdge > 0.5) {
    // 卡片外圈及叠层彩虹金属厚边（高饱和七彩虹光 + 层间细暗分隔线，精准呈现叠卡厚度层次）
    float rainbowPos = vUv.x * 1.65 + uAngle.x * 0.55 + uCardIdx * 0.045;
    vec3 rainbow = 0.54 + 0.46 * cos(vec3(0.15, 2.25, 4.35) + rainbowPos * 5.2);
    vec2 s = abs((vUv - 0.5) * vec2(1.0, 1.402)) - vec2(0.443, 0.644);
    float d = 0.057 - (length(max(vec2(0.0), s)) + min(0.0, max(s.x, s.y)));
    // 外沿极细深色描边分隔相邻每一张卡
    float hairline = smoothstep(0.002, 0.009, d);
    float shade = mix(0.62, 1.04, smoothstep(0.0, 0.028, d)) * (1.0 - uCardIdx * 0.022);
    vec3 metal = mix(vec3(0.84, 0.88, 0.93), rainbow, 0.78) * shade;
    vec3 col = mix(vec3(0.12, 0.16, 0.22), metal, uIsEdge > 1.5 ? hairline : 1.0);
    fragColor = vec4(clamp(col, 0.0, 1.0), uOpacity);
    return;
  }

  vec3 art = texture(uCardTex, vec2(vUv.x, 1.0 - vUv.y)).rgb;
  // 圆角卡片内圈细彩虹全息金属镶边
  vec2 p = vUv;
  vec2 s = abs((p - 0.5) * vec2(1.0, 1.421)) - vec2(0.445, 0.6555);
  float d = 0.055 - (length(max(vec2(0.0), s)) + min(0.0, max(s.x, s.y)));
  float sheen = exp(-pow((v - 0.55) * 4.5, 2.0));
  vec3 rim = mix(0.42 + 0.58 * iridescence, vec3(0.04, 0.07, 0.10), smoothstep(0.009, 0.012, d));
  rim = mix(rim, 0.48 + 0.52 * iridescence, smoothstep(0.015, 0.017, d) * (1.0 - smoothstep(0.022, 0.024, d)));
  vec3 face = art + iridescence * sheen * 0.14 * (1.0 - art * 0.7);
  vec3 col = mix(rim, face, smoothstep(0.024, 0.026, d));
  fragColor = vec4(col, uOpacity);
}`;

// —— 底部柔和椭圆投影着色器 ——
const SHADOW_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;
uniform mat4 uProj;
uniform mat4 uView;
uniform mat4 uModel;
out vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = uProj * uView * uModel * vec4(aPos, 1.0);
}`;

const SHADOW_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform float uOpacity;
void main() {
  vec2 q = vUv - 0.5;
  float d = exp(-dot(q * q, vec2(22.0, 40.0))) * 0.12 + exp(-dot(q * q, vec2(38.0, 185.0))) * 0.26;
  fragColor = vec4(0.06, 0.08, 0.11, d * uOpacity);
}`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
	const s = gl.createShader(type);
	if (!s) return null;
	gl.shaderSource(s, src);
	gl.compileShader(s);
	if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
		gl.deleteShader(s);
		return null;
	}
	return s;
}

function linkProgram(gl: WebGL2RenderingContext, vSrc: string, fSrc: string): WebGLProgram | null {
	const vs = compileShader(gl, gl.VERTEX_SHADER, vSrc);
	const fs = compileShader(gl, gl.FRAGMENT_SHADER, fSrc);
	if (!vs || !fs) {
		if (vs) gl.deleteShader(vs);
		if (fs) gl.deleteShader(fs);
		return null;
	}
	const prog = gl.createProgram();
	if (!prog) {
		gl.deleteShader(vs);
		gl.deleteShader(fs);
		return null;
	}
	gl.attachShader(prog, vs);
	gl.attachShader(prog, fs);
	gl.linkProgram(prog);
	gl.deleteShader(vs);
	gl.deleteShader(fs);
	if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
		gl.deleteProgram(prog);
		return null;
	}
	return prog;
}

function createCrinkleNormalCanvas(): HTMLCanvasElement {
	const size = 256;
	const height = new Float32Array(size * size);
	const hash = (x: number, y: number) => {
		const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
		return n - Math.floor(n);
	};
	const vnoise = (x: number, y: number) => {
		const ix = Math.floor(x);
		const iy = Math.floor(y);
		const fx = x - ix;
		const fy = y - iy;
		const ux = fx * fx * (3 - 2 * fx);
		const uy = fy * fy * (3 - 2 * fy);
		return lerp(
			lerp(hash(ix, iy), hash(ix + 1, iy), ux),
			lerp(hash(ix, iy + 1), hash(ix + 1, iy + 1), ux),
			uy,
		);
	};

	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			let u = (x / size) * 7.2;
			let v = (y / size) * 10.0;
			let amp = 0.56;
			let acc = 0;
			for (let o = 0; o < 4; o++) {
				const ridge = 1 - Math.abs(vnoise(u, v) * 2 - 1);
				acc += ridge * ridge * amp;
				const nu = u * 1.65 - v * 1.05 + 3.1;
				const nv = u * 1.05 + v * 1.65 + 1.7;
				u = nu;
				v = nv;
				amp *= 0.48;
			}
			height[y * size + x] = acc;
		}
	}

	const canvas = document.createElement("canvas");
	canvas.width = size;
	canvas.height = size;
	const ctx = canvas.getContext("2d");
	if (!ctx) return canvas;
	const imgData = ctx.createImageData(size, size);
	const d = imgData.data;
	for (let y = 0; y < size; y++) {
		const ym = (y - 1 + size) % size;
		const yp = (y + 1) % size;
		for (let x = 0; x < size; x++) {
			const xm = (x - 1 + size) % size;
			const xp = (x + 1) % size;
			const dx = (height[y * size + xp] - height[y * size + xm]) * 6.8;
			const dy = (height[yp * size + x] - height[ym * size + x]) * 6.8;
			const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
			const idx = (y * size + x) * 4;
			d[idx] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
			d[idx + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
			d[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
			d[idx + 3] = 255;
		}
	}
	ctx.putImageData(imgData, 0, 0);
	return canvas;
}

function createOuterFoilNormalCanvas(): HTMLCanvasElement {
	const w = 256;
	const h = 384;
	const canvas = document.createElement("canvas");
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext("2d");
	if (!ctx) return canvas;
	const imgData = ctx.createImageData(w, h);
	const d = imgData.data;
	for (let y = 0; y < h; y++) {
		const v = 1 - y / h;
		const inCrimp = v > 0.888 || v < 0.07;
		for (let x = 0; x < w; x++) {
			let nx = 0;
			let ny = 0;
			if (inCrimp) {
				ny = Math.sin((y / h) * Math.PI * 190) * 0.72;
			} else {
				nx = Math.sin(x * 0.065 + Math.sin(y * 0.04) * 1.25) * 0.055;
				ny = Math.cos(y * 0.05 + Math.sin(x * 0.04) * 1.15) * 0.045;
			}
			const idx = (y * w + x) * 4;
			d[idx] = Math.round((nx * 0.5 + 0.5) * 255);
			d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
			d[idx + 2] = 255;
			d[idx + 3] = 255;
		}
	}
	ctx.putImageData(imgData, 0, 0);
	return canvas;
}

/**
 * 将任意卡包封面图合成为带有「金属拉丝锯齿封边 + 粉红条纹撕拉带 + 双向箭头刻度 + 撕口三角缺口 + 底部星徽铭牌」
 * 的高清潮玩卡包整面贴图（支持后台上传任意自定义封面自动套版）。
 */
function composePackCoverCanvas(img: HTMLImageElement | null, sublabel: string): HTMLCanvasElement {
	const W = 768;
	const H = 1242;
	const canvas = document.createElement("canvas");
	canvas.width = W;
	canvas.height = H;
	const ctx = canvas.getContext("2d");
	if (!ctx) return canvas;

	const tearY = Math.round(H * (1 - TEAR_V)); // ~143px from top
	const botSeamY = Math.round(H * 0.938); // ~1165px

	// 深色底
	ctx.fillStyle = "#161a24";
	ctx.fillRect(0, 0, W, H);

	// 1) 主封面画幅（cover-fit 居中铺满）
	if (img && img.naturalWidth > 0) {
		const bodyTop = tearY - 8;
		const bodyH = botSeamY - bodyTop + 8;
		const scale = Math.max(W / img.naturalWidth, bodyH / img.naturalHeight);
		const dw = img.naturalWidth * scale;
		const dh = img.naturalHeight * scale;
		ctx.save();
		ctx.beginPath();
		ctx.rect(0, bodyTop, W, bodyH);
		ctx.clip();
		ctx.drawImage(img, (W - dw) * 0.5, bodyTop + (bodyH - dh) * 0.5, dw, dh);
		ctx.restore();
	}

	// 2) 左右两侧热压暗色金属收边 + 精致技术刻度线
	const leftGrad = ctx.createLinearGradient(0, 0, W * 0.08, 0);
	leftGrad.addColorStop(0, "rgba(12, 16, 24, 0.88)");
	leftGrad.addColorStop(0.5, "rgba(18, 24, 34, 0.35)");
	leftGrad.addColorStop(1, "rgba(18, 24, 34, 0)");
	ctx.fillStyle = leftGrad;
	ctx.fillRect(0, tearY, W * 0.08, botSeamY - tearY);

	const rightGrad = ctx.createLinearGradient(W, 0, W * 0.92, 0);
	rightGrad.addColorStop(0, "rgba(12, 16, 24, 0.88)");
	rightGrad.addColorStop(0.5, "rgba(18, 24, 34, 0.35)");
	rightGrad.addColorStop(1, "rgba(18, 24, 34, 0)");
	ctx.fillStyle = rightGrad;
	ctx.fillRect(W * 0.92, tearY, W * 0.08, botSeamY - tearY);

	// 两侧细白技术边线与短刻度
	ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
	ctx.lineWidth = 2;
	ctx.beginPath();
	ctx.moveTo(22, tearY + 28);
	ctx.lineTo(22, botSeamY - 28);
	ctx.moveTo(W - 22, tearY + 28);
	ctx.lineTo(W - 22, botSeamY - 28);
	ctx.stroke();

	// 3) 底部通透渐变 + 潮流圆徽与身份标签
	const botOverlay = ctx.createLinearGradient(0, botSeamY - 220, 0, botSeamY);
	botOverlay.addColorStop(0, "rgba(14, 18, 26, 0)");
	botOverlay.addColorStop(0.6, "rgba(14, 18, 26, 0.62)");
	botOverlay.addColorStop(1, "rgba(12, 16, 24, 0.94)");
	ctx.fillStyle = botOverlay;
	ctx.fillRect(0, botSeamY - 220, W, 220);

	// 底部水平细线与中央菱星圆徽
	const badgeY = botSeamY - 76;
	ctx.strokeStyle = "rgba(255, 255, 255, 0.65)";
	ctx.lineWidth = 2.5;
	ctx.beginPath();
	ctx.moveTo(46, badgeY);
	ctx.lineTo(W * 0.5 - 64, badgeY);
	ctx.moveTo(W * 0.5 + 64, badgeY);
	ctx.lineTo(W - 46, badgeY);
	ctx.stroke();

	ctx.save();
	ctx.translate(W * 0.5, badgeY);
	ctx.beginPath();
	ctx.arc(0, 0, 52, 0, Math.PI * 2);
	ctx.fillStyle = "#111622";
	ctx.fill();
	ctx.lineWidth = 4;
	ctx.strokeStyle = "#f2f4f8";
	ctx.stroke();

	ctx.beginPath();
	ctx.arc(0, 0, 42, 0, Math.PI * 2);
	ctx.lineWidth = 2.5;
	ctx.strokeStyle = "#ff5c93";
	ctx.setLineDash([5, 5]);
	ctx.stroke();
	ctx.setLineDash([]);

	ctx.beginPath();
	ctx.moveTo(0, -28);
	ctx.lineTo(9, -9);
	ctx.lineTo(28, 0);
	ctx.lineTo(9, 9);
	ctx.lineTo(0, 28);
	ctx.lineTo(-9, 9);
	ctx.lineTo(-28, 0);
	ctx.lineTo(-9, -9);
	ctx.closePath();
	ctx.fillStyle = "#eef2f8";
	ctx.fill();
	ctx.restore();

	if (sublabel) {
		ctx.font = "600 22px ui-monospace, SFMono-Regular, Menlo, monospace";
		ctx.fillStyle = "rgba(244, 246, 250, 0.88)";
		ctx.textAlign = "center";
		ctx.fillText(sublabel.slice(0, 28), W * 0.5, badgeY - 68);
	}

	// 4) 顶部铝箔压纹 + 标志性粉红条纹撕拉带（>>> ||||||| <<<）
	const drawMetalCrimp = (y0: number, h: number) => {
		const mg = ctx.createLinearGradient(0, y0, W, y0);
		mg.addColorStop(0, "#5c6472");
		mg.addColorStop(0.18, "#d4dce6");
		mg.addColorStop(0.45, "#747d8c");
		mg.addColorStop(0.75, "#e2e8f0");
		mg.addColorStop(1, "#58606e");
		ctx.fillStyle = mg;
		ctx.fillRect(0, y0, W, h);
		for (let y = y0; y < y0 + h; y += 5) {
			ctx.fillStyle = y % 10 === 0 ? "rgba(15, 20, 28, 0.35)" : "rgba(255, 255, 255, 0.32)";
			ctx.fillRect(0, y, W, 2);
		}
	};

	drawMetalCrimp(0, 44);

	// 粉红高饱和撕拉条纹带
	const bandTop = 44;
	const bandH = 74;
	const pg = ctx.createLinearGradient(0, bandTop, 0, bandTop + bandH);
	pg.addColorStop(0, "#ff7aa8");
	pg.addColorStop(0.5, "#ff4d8b");
	pg.addColorStop(1, "#e63977");
	ctx.fillStyle = pg;
	ctx.fillRect(0, bandTop, W, bandH);

	// 精致水平细白条纹
	ctx.fillStyle = "rgba(255, 255, 255, 0.42)";
	for (let y = bandTop + 7; y < bandTop + bandH - 4; y += 9) {
		ctx.fillRect(0, y, W, 2.5);
	}

	// 左侧 >>> 与右侧 <<< 粗黑撕拉导向箭头
	ctx.strokeStyle = "#141821";
	ctx.lineWidth = 8;
	ctx.lineCap = "round";
	ctx.lineJoin = "miter";
	for (let i = 0; i < 3; i++) {
		const lx = 48 + i * 32;
		ctx.beginPath();
		ctx.moveTo(lx, bandTop + 16);
		ctx.lineTo(lx + 20, bandTop + bandH * 0.5);
		ctx.lineTo(lx, bandTop + bandH - 16);
		ctx.stroke();

		const rx = W - 48 - i * 32;
		ctx.beginPath();
		ctx.moveTo(rx, bandTop + 16);
		ctx.lineTo(rx - 20, bandTop + bandH * 0.5);
		ctx.lineTo(rx, bandTop + bandH - 16);
		ctx.stroke();
	}

	// 中央黑白分段条形码刻度
	ctx.fillStyle = "#141821";
	const tickCount = 13;
	const tickSpan = 320;
	const tickStart = (W - tickSpan) * 0.5;
	for (let i = 0; i < tickCount; i++) {
		const tx = tickStart + (i / (tickCount - 1)) * tickSpan - 7;
		ctx.fillRect(tx, bandTop + 26, 13, 22);
		ctx.fillStyle = "#ffffff";
		ctx.fillRect(tx + 13, bandTop + 26, 8, 22);
		ctx.fillStyle = "#141821";
	}

	// 撕裂线金属过渡条
	drawMetalCrimp(bandTop + bandH, tearY - (bandTop + bandH) + 8);
	ctx.fillStyle = "#121620";
	ctx.fillRect(0, tearY - 2, W, 6);

	// 撕口左右粉红三角定位缺口（视觉引导手指撕开起点）
	ctx.fillStyle = "#ff4d8b";
	ctx.beginPath();
	ctx.moveTo(92, tearY + 2);
	ctx.lineTo(118, tearY + 14);
	ctx.lineTo(92, tearY + 26);
	ctx.closePath();
	ctx.fill();

	ctx.beginPath();
	ctx.moveTo(W - 92, tearY + 2);
	ctx.lineTo(W - 118, tearY + 14);
	ctx.lineTo(W - 92, tearY + 26);
	ctx.closePath();
	ctx.fill();

	// 5) 底部热压黑粉条纹 + 金属锯齿压纹
	ctx.fillStyle = "#151923";
	ctx.fillRect(0, botSeamY, W, 18);
	ctx.fillStyle = "#ff4d8b";
	ctx.fillRect(0, botSeamY + 16, W, 10);
	drawMetalCrimp(botSeamY + 26, H - (botSeamY + 26));

	return canvas;
}

interface DynamicGridMesh {
	vao: WebGLVertexArrayObject;
	posBuf: WebGLBuffer;
	normBuf: WebGLBuffer;
	positions: Float32Array;
	normals: Float32Array;
	indices: Uint16Array;
	cols: number;
	rows: number;
}

function createGridMesh(
	gl: WebGL2RenderingContext,
	cols: number,
	rows: number,
	v0: number,
	v1: number,
	zigBottom: boolean,
	zigTop: boolean,
): DynamicGridMesh | null {
	const count = (cols + 1) * (rows + 1);
	const positions = new Float32Array(count * 3);
	const normals = new Float32Array(count * 3);
	const uvs = new Float32Array(count * 2);
	const indices = new Uint16Array(cols * rows * 6);

	for (let r = 0; r <= rows; r++) {
		const v = lerp(v0, v1, r / rows);
		for (let c = 0; c <= cols; c++) {
			const u = c / cols;
			const idx = r * (cols + 1) + c;
			const x = (u - 0.5) * PACK_W;
			let y = (v - 0.5) * PACK_H;
			if (zigBottom && r === 0 && c % 2 === 1) y += 0.046;
			if (zigTop && r === rows && c % 2 === 1) y -= 0.046;
			positions[idx * 3] = x;
			positions[idx * 3 + 1] = y;
			positions[idx * 3 + 2] = 0;
			normals[idx * 3 + 2] = 1;
			uvs[idx * 2] = u;
			uvs[idx * 2 + 1] = v;
		}
	}

	let ptr = 0;
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			const p = r * (cols + 1) + c;
			const p1 = p + 1;
			const p2 = p + (cols + 1);
			const p3 = p2 + 1;
			indices[ptr++] = p;
			indices[ptr++] = p1;
			indices[ptr++] = p3;
			indices[ptr++] = p;
			indices[ptr++] = p3;
			indices[ptr++] = p2;
		}
	}

	const vao = gl.createVertexArray();
	const posBuf = gl.createBuffer();
	const normBuf = gl.createBuffer();
	const uvBuf = gl.createBuffer();
	const idxBuf = gl.createBuffer();
	if (!vao || !posBuf || !normBuf || !uvBuf || !idxBuf) return null;

	gl.bindVertexArray(vao);
	gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
	gl.bufferData(gl.ARRAY_BUFFER, positions, gl.DYNAMIC_DRAW);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

	gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
	gl.bufferData(gl.ARRAY_BUFFER, normals, gl.DYNAMIC_DRAW);
	gl.enableVertexAttribArray(1);
	gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

	gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
	gl.bufferData(gl.ARRAY_BUFFER, uvs, gl.STATIC_DRAW);
	gl.enableVertexAttribArray(2);
	gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);

	gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
	gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
	gl.bindVertexArray(null);

	return { vao, posBuf, normBuf, positions, normals, indices, cols, rows };
}

function recomputeAndUploadNormals(gl: WebGL2RenderingContext, mesh: DynamicGridMesh) {
	const { positions, normals, indices } = mesh;
	normals.fill(0);
	for (let i = 0; i < indices.length; i += 3) {
		const ia = indices[i] * 3;
		const ib = indices[i + 1] * 3;
		const ic = indices[i + 2] * 3;
		const ax = positions[ib] - positions[ia];
		const ay = positions[ib + 1] - positions[ia + 1];
		const az = positions[ib + 2] - positions[ia + 2];
		const bx = positions[ic] - positions[ia];
		const by = positions[ic + 1] - positions[ia + 1];
		const bz = positions[ic + 2] - positions[ia + 2];
		const nx = ay * bz - az * by;
		const ny = az * bx - ax * bz;
		const nz = ax * by - ay * bx;
		normals[ia] += nx;
		normals[ia + 1] += ny;
		normals[ia + 2] += nz;
		normals[ib] += nx;
		normals[ib + 1] += ny;
		normals[ib + 2] += nz;
		normals[ic] += nx;
		normals[ic + 1] += ny;
		normals[ic + 2] += nz;
	}
	for (let i = 0; i < normals.length; i += 3) {
		const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
		normals[i] /= len;
		normals[i + 1] /= len;
		normals[i + 2] /= len;
	}

	gl.bindBuffer(gl.ARRAY_BUFFER, mesh.posBuf);
	gl.bufferSubData(gl.ARRAY_BUFFER, 0, positions);
	gl.bindBuffer(gl.ARRAY_BUFFER, mesh.normBuf);
	gl.bufferSubData(gl.ARRAY_BUFFER, 0, normals);
}

interface RoundedCardGeo {
	faceVao: WebGLVertexArrayObject;
	faceCount: number;
	edgeVao: WebGLVertexArrayObject;
	edgeCount: number;
}

/** 构造带圆角厚边（extruded rounded rectangle）的 3D 卡片网格：正面贴插画，外圈厚边贴彩虹全息金属。 */
function createRoundedCardGeo(gl: WebGL2RenderingContext): RoundedCardGeo | null {
	const hw = CARD_W * 0.5;
	const hh = CARD_H * 0.5;
	const r = CARD_CORNER;
	const segs = 8;
	const ring: [number, number][] = [];

	const corners: [number, number, number, number][] = [
		[hw - r, hh - r, 0, Math.PI * 0.5],
		[-hw + r, hh - r, Math.PI * 0.5, Math.PI],
		[-hw + r, -hh + r, Math.PI, Math.PI * 1.5],
		[hw - r, -hh + r, Math.PI * 1.5, Math.PI * 2],
	];
	for (const [cx, cy, a0, a1] of corners) {
		for (let i = 0; i <= segs; i++) {
			const a = lerp(a0, a1, i / segs);
			ring.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
		}
	}

	const n = ring.length;
	const hz = 0.008;

	// 正面扇形三角网
	const fPos: number[] = [0, 0, hz];
	const fNorm: number[] = [0, 0, 1];
	const fUv: number[] = [0.5, 0.5];
	const fIdx: number[] = [];
	for (let i = 0; i < n; i++) {
		const [x, y] = ring[i];
		fPos.push(x, y, hz);
		fNorm.push(0, 0, 1);
		fUv.push(x / CARD_W + 0.5, y / CARD_H + 0.5);
	}
	for (let i = 0; i < n; i++) {
		const next = (i + 1) % n;
		fIdx.push(0, i + 1, next + 1);
	}

	// 外圈厚边环带（呈现清晰可见的彩虹叠层卡边）
	const ePos: number[] = [];
	const eNorm: number[] = [];
	const eUv: number[] = [];
	const eIdx: number[] = [];
	for (let i = 0; i <= n; i++) {
		const [x, y] = ring[i % n];
		const [px, py] = ring[(i - 1 + n) % n];
		const [nxp, nyp] = ring[(i + 1) % n];
		const tx = nxp - px;
		const ty = nyp - py;
		const len = Math.hypot(tx, ty) || 1;
		const ox = ty / len;
		const oy = -tx / len;
		const u = x / CARD_W + 0.5;
		const v = y / CARD_H + 0.5;
		ePos.push(x, y, hz, x, y, -hz);
		eNorm.push(ox, oy, 0.15, ox, oy, -0.15);
		eUv.push(u, v, u, v);
	}
	for (let i = 0; i < n; i++) {
		const a = i * 2;
		const b = a + 1;
		const c = a + 2;
		const d = a + 3;
		eIdx.push(a, b, d, a, d, c);
	}

	const buildVao = (pos: number[], norm: number[], uv: number[], idx: number[]) => {
		const vao = gl.createVertexArray();
		const pb = gl.createBuffer();
		const nb = gl.createBuffer();
		const ub = gl.createBuffer();
		const ib = gl.createBuffer();
		if (!vao || !pb || !nb || !ub || !ib) return null;
		gl.bindVertexArray(vao);
		gl.bindBuffer(gl.ARRAY_BUFFER, pb);
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pos), gl.STATIC_DRAW);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

		gl.bindBuffer(gl.ARRAY_BUFFER, nb);
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(norm), gl.STATIC_DRAW);
		gl.enableVertexAttribArray(1);
		gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

		gl.bindBuffer(gl.ARRAY_BUFFER, ub);
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uv), gl.STATIC_DRAW);
		gl.enableVertexAttribArray(2);
		gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);

		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
		gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
		gl.bindVertexArray(null);
		return vao;
	};

	const faceVao = buildVao(fPos, fNorm, fUv, fIdx);
	const edgeVao = buildVao(ePos, eNorm, eUv, eIdx);
	if (!faceVao || !edgeVao) return null;
	return { faceVao, faceCount: fIdx.length, edgeVao, edgeCount: eIdx.length };
}

function uploadCanvasTex(
	gl: WebGL2RenderingContext,
	tex: WebGLTexture,
	src: HTMLCanvasElement | HTMLImageElement,
	repeat = false,
) {
	gl.bindTexture(gl.TEXTURE_2D, tex);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
}

export interface PackWebGLController {
	setAssets: (coverUrl: string, peekUrl: string, sublabel: string) => void;
	setAutoExtractAfterTear: (autoExtract: boolean) => void;
	resize: (width: number, height: number) => void;
	/** 鼠标悬停归一化坐标 [-1, 1]（用于 3D 视差倾斜）。 */
	setPointerNDC: (nx: number, ny: number) => void;
	/** 按下卡包画布：自动判断落点（顶部撕拉带 / 探出卡堆 / 袋肚按压）。 */
	pointerDown: (
		nx: number,
		ny: number,
		clientX: number,
		clientY: number,
	) => "tear" | "draw" | "belly" | null;
	pointerMove: (nx: number, ny: number, clientX: number, clientY: number) => void;
	pointerUp: (cancelled: boolean) => void;
	/** 一键自动撕开铝箔条（autoExtract=true 时撕开停顿后自动抽出卡堆，false 时停在银色开口等手拉抽出）。 */
	triggerAutoRip: (autoExtract: boolean) => void;
	/** 撕开停留在银色开口态时，一键或点击抽出卡堆。 */
	triggerExtract: () => void;
	getSnapshot: () => PackSimSnapshot;
	dispose: () => void;
}

/**
 * 创建 WebGL2 3D 鼓胀铝箔卡包控制器；若运行环境不支持 WebGL2（如 jsdom 单测），返回 null。
 */
export function createPackWebGLController(
	canvas: HTMLCanvasElement,
	callbacks: PackWebGLCallbacks,
): PackWebGLController | null {
	let gl: WebGL2RenderingContext | null = null;
	try {
		gl = canvas.getContext("webgl2", {
			alpha: true,
			antialias: true,
			depth: true,
			premultipliedAlpha: false,
			powerPreference: "high-performance",
		});
	} catch {
		return null;
	}
	if (!gl) return null;

	const foilProg = linkProgram(gl, FOIL_VERT, FOIL_FRAG);
	const cardProg = linkProgram(gl, CARD_VERT, CARD_FRAG);
	const shadowProg = linkProgram(gl, SHADOW_VERT, SHADOW_FRAG);
	if (!foilProg || !cardProg || !shadowProg) return null;

	const frontMesh = createGridMesh(gl, COLS, BODY_ROWS, 0, TEAR_V, true, false);
	const backMesh = createGridMesh(gl, COLS, BODY_ROWS, 0, TEAR_V, true, false);
	const stripMesh = createGridMesh(gl, COLS, STRIP_ROWS, TEAR_V, 1, false, true);
	const cardGeo = createRoundedCardGeo(gl);
	if (!frontMesh || !backMesh || !stripMesh || !cardGeo) return null;

	// 底部椭圆阴影平面
	const shadowVao = gl.createVertexArray();
	const sPosBuf = gl.createBuffer();
	const sUvBuf = gl.createBuffer();
	const sIdxBuf = gl.createBuffer();
	if (!shadowVao || !sPosBuf || !sUvBuf || !sIdxBuf) return null;
	gl.bindVertexArray(shadowVao);
	gl.bindBuffer(gl.ARRAY_BUFFER, sPosBuf);
	gl.bufferData(
		gl.ARRAY_BUFFER,
		new Float32Array([-2.1, -0.36, 0, 2.1, -0.36, 0, 2.1, 0.36, 0, -2.1, 0.36, 0]),
		gl.STATIC_DRAW,
	);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
	gl.bindBuffer(gl.ARRAY_BUFFER, sUvBuf);
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), gl.STATIC_DRAW);
	gl.enableVertexAttribArray(1);
	gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
	gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, sIdxBuf);
	gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
	gl.bindVertexArray(null);

	const coverTex = gl.createTexture();
	const outerNormTex = gl.createTexture();
	const crinkleNormTex = gl.createTexture();
	const cardTex = gl.createTexture();
	if (!coverTex || !outerNormTex || !crinkleNormTex || !cardTex) return null;

	uploadCanvasTex(gl, coverTex, composePackCoverCanvas(null, ""));
	uploadCanvasTex(gl, outerNormTex, createOuterFoilNormalCanvas(), false);
	uploadCanvasTex(gl, crinkleNormTex, createCrinkleNormalCanvas(), true);

	// 初始卡片占位纹理
	gl.bindTexture(gl.TEXTURE_2D, cardTex);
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
		new Uint8Array([32, 38, 52, 255]),
	);

	// 缓存 uniform 句柄
	const fLoc = {
		proj: gl.getUniformLocation(foilProg, "uProj"),
		view: gl.getUniformLocation(foilProg, "uView"),
		model: gl.getUniformLocation(foilProg, "uModel"),
		cover: gl.getUniformLocation(foilProg, "uCoverTex"),
		outerN: gl.getUniformLocation(foilProg, "uOuterNorm"),
		crinkleN: gl.getUniformLocation(foilProg, "uCrinkleNorm"),
		camPos: gl.getUniformLocation(foilProg, "uCamPos"),
		opacity: gl.getUniformLocation(foilProg, "uOpacity"),
		mode: gl.getUniformLocation(foilProg, "uMode"),
	};
	const cLoc = {
		proj: gl.getUniformLocation(cardProg, "uProj"),
		view: gl.getUniformLocation(cardProg, "uView"),
		model: gl.getUniformLocation(cardProg, "uModel"),
		tex: gl.getUniformLocation(cardProg, "uCardTex"),
		angle: gl.getUniformLocation(cardProg, "uAngle"),
		idx: gl.getUniformLocation(cardProg, "uCardIdx"),
		isEdge: gl.getUniformLocation(cardProg, "uIsEdge"),
		opacity: gl.getUniformLocation(cardProg, "uOpacity"),
	};
	const sLoc = {
		proj: gl.getUniformLocation(shadowProg, "uProj"),
		view: gl.getUniformLocation(shadowProg, "uView"),
		model: gl.getUniformLocation(shadowProg, "uModel"),
		opacity: gl.getUniformLocation(shadowProg, "uOpacity"),
	};

	// 撕拉条 1D 链条节点（驱动真实 3D 卷曲与抛飞翻滚）
	const stripNodes = Array.from({ length: COLS + 1 }, (_, c) => ({
		x: (c / COLS - 0.5) * PACK_W,
		y: STRIP_CY,
		z: 0.016,
		twist: 0,
	}));

	const sim = {
		time: 0,
		beat: "sealed" as PackBeat,
		autoExtractAfterTear: true,
		pointerX: 0,
		pointerY: 0,
		tiltX: 0,
		tiltY: 0,
		// 袋肚按压态
		pressingBelly: false,
		bellyPress: 0,
		bellyU: 0.5,
		bellyV: 0.45,
		// 撕开物理态
		tearDir: 1 as 1 | -1,
		pinchTension: 0,
		yielded: false,
		recoilKick: 0,
		tearProgress: 0,
		exhaled: false,
		airPressure: 1,
		mouthGape: 0,
		pullAngleY: 0,
		// 撕拉条卷曲与脱离抛飞
		stripDetached: false,
		stripVelX: 0,
		stripVelY: 0,
		stripVelZ: 0,
		stripSpin: 0,
		stripPitch: 0.36,
		stripPitchVel: 0,
		stripYaw: 0.5,
		stripYawVel: 0,
		stripCurl: 0.34,
		stripCurlVel: 0,
		// 卡堆探出与抽出进度（0=袋内, 0.34=撕开银口半探出, 1.0=完全抽出且袋身滑落）
		cardExtract: 0,
		cardExtractTarget: 0,
		extractDoneNotified: false,
		// 拖拽状态
		dragMode: null as "tear" | "draw" | "belly" | null,
		dragStartClientX: 0,
		dragStartClientY: 0,
		dragMovedPx: 0,
		dragWorldX: 0,
		dragWorldY: 0,
		lastSlideSoundAt: 0,
		// 自动剧本驱动器
		autoRip: null as { startedAt: number; span: number; autoExtract: boolean } | null,
		autoExtractAt: -1,
		autoExtractAnim: null as { startedAt: number; span: number; from: number } | null,
		// 视口与相机
		width: 480,
		height: 540,
		camZ: 8.4,
	};

	const setBeat = (next: PackBeat) => {
		if (sim.beat === next) return;
		sim.beat = next;
		callbacks.onBeatChange?.(next);
	};

	const detachStrip = (speedBoost = 1.0) => {
		if (sim.stripDetached) return;
		sim.stripDetached = true;
		sim.tearProgress = 1;
		sim.pinchTension = 0;
		sim.recoilKick = 0.72;
		sim.stripVelX = sim.tearDir * (3.5 + clamp(speedBoost, 0.3, 1.6) * 1.4);
		sim.stripVelY = 1.45 + sim.pullAngleY * 0.7;
		sim.stripVelZ = 0.55;
		sim.stripSpin = -sim.tearDir * 4.2;
		sim.cardExtractTarget = 0.34;
		setBeat("mouth");
		callbacks.onStripDetach?.();

		if (sim.autoExtractAfterTear) {
			// 自动模式：在银色开口 + 彩虹厚边卡堆探出态稍作停顿（440ms）供观赏，随后丝滑抽出
			sim.autoExtractAt = sim.time + 0.44;
		}
	};

	const startExtractToEnd = () => {
		if (sim.beat === "extracting" || sim.beat === "done") return;
		sim.autoExtractAt = -1;
		sim.dragMode = null;
		setBeat("extracting");
		callbacks.onCardSlide?.();
		sim.autoExtractAnim = {
			startedAt: sim.time,
			span: 0.62,
			from: sim.cardExtract,
		};
	};

	const ndcToWorldXY = (nx: number, ny: number): [number, number] => {
		const aspect = Math.max(0.4, sim.width / Math.max(1, sim.height));
		const halfH = Math.tan((31 * Math.PI) / 360) * sim.camZ;
		const halfW = halfH * aspect;
		return [nx * halfW, ny * halfH];
	};

	const updateBodyGeometry = (dt: number) => {
		sim.airPressure = lerp(sim.airPressure, sim.exhaled ? 0.56 : 1.0, Math.min(1, dt * 6.5));
		const targetMouth = sim.stripDetached
			? 1.0
			: sim.yielded
				? clamp(sim.tearProgress * 0.45, 0, 0.45)
				: 0;
		sim.mouthGape = lerp(sim.mouthGape, targetMouth, Math.min(1, dt * 7.5));
		sim.bellyPress = lerp(sim.bellyPress, sim.pressingBelly ? 1 : 0, Math.min(1, dt * 14));
		sim.recoilKick = Math.max(0, sim.recoilKick - dt * 5.2);

		const startU = sim.tearDir === 1 ? 0 : 1;
		const fPos = frontMesh.positions;
		const bPos = backMesh.positions;

		for (let r = 0; r <= BODY_ROWS; r++) {
			const a = r / BODY_ROWS;
			const v = a * TEAR_V;
			const baseY = (v - 0.5) * PACK_H;
			for (let c = 0; c <= COLS; c++) {
				const u = c / COLS;
				const idx = (r * (COLS + 1) + c) * 3;
				let x = (u - 0.5) * PACK_W;
				let y = baseY;
				if (r === 0 && c % 2 === 1) y += 0.046;
				y += JAGGED_TEAR[c] * smoothstep(0.75, 1.0, a);

				const sideFin =
					0.079 * smoothstep(0, 0.049, Math.min(u, 1 - u)) * smoothstep(0.048, 0.078, v);
				// 为袋内卡堆预留充足前后容腔厚度，彻底杜绝卡片底角穿模露出前铝箔
				const cardPocket =
					0.112 *
					smoothstep(0.02, 0.06, Math.min(u, 1 - u)) *
					smoothstep(0.052, 0.095, v) *
					smoothstep(TEAR_V + 0.02, TEAR_V - 0.02, v);
				let zFront = Math.max(pillowZ(u, v, sim.airPressure) + sideFin, cardPocket);
				let zBack = Math.min(-pillowZ(u, v, sim.airPressure) - sideFin, -cardPocket);

				// 按压袋肚产生真实的凹陷与周围微鼓
				if (sim.bellyPress > 0.005) {
					const dx = (u - sim.bellyU) * PACK_W;
					const dy = (v - sim.bellyV) * PACK_H;
					const d2 = dx * dx + dy * dy;
					zFront = Math.max(
						0.025,
						zFront -
							Math.exp(-d2 / 0.22) * 0.135 * sim.bellyPress +
							Math.exp(-d2 / 1.35) * 0.03 * sim.bellyPress,
					);
				}

				// 撕口断裂前的拉扯张力波纹
				if (sim.pinchTension > 0.01 && !sim.yielded) {
					const du = u - startU;
					const dv = v - TEAR_V;
					const dist = Math.hypot(du * PACK_W, dv * PACK_H);
					const ang = Math.atan2(dv, du * sim.tearDir);
					const falloff = Math.exp(-dist * 1.45);
					zFront += Math.sin(ang * 16 + dist * 6.5) * 0.044 * sim.pinchTension * falloff;
					const pull = Math.exp(-dist * 2.6);
					x += sim.tearDir * 0.075 * sim.pinchTension * pull;
					y += sim.pullAngleY * 0.05 * sim.pinchTension * pull;
				}

				// 撕开后袋口自然外翻张开（前唇向前微卷、后壁向后上张开露出银色内腔）
				const along = sim.tearDir === 1 ? u : 1 - u;
				const tornMask = sim.stripDetached
					? 1
					: sim.yielded
						? smoothstep(sim.tearProgress + 0.04, sim.tearProgress - 0.08, along)
						: 0;
				const spanBell = Math.max(0, Math.sin(u * Math.PI)) ** 0.48;
				const upperFade = smoothstep(0.56, 1.0, a);
				const rimFade = smoothstep(0.84, 1.0, a);
				const gapeFront = (tornMask * 0.12 + sim.mouthGape * 0.3) * spanBell * upperFade;
				const cardPush =
					sim.cardExtract > 0.08 && sim.cardExtract < 0.88
						? Math.sin(sim.cardExtract * Math.PI) * 0.09 * spanBell * upperFade
						: 0;

				zFront +=
					gapeFront +
					cardPush +
					(tornMask * 0.07 + sim.mouthGape * 0.11) * rimFade * spanBell;
				const yFront = y - (tornMask * 0.045 + sim.mouthGape * 0.125) * rimFade * spanBell;
				zBack -= sim.mouthGape * 0.24 * spanBell * upperFade;
				// 后壁袋口微抬但低于探出的彩虹卡堆顶边，让 9 层彩虹金属卡边高出银色开口清晰可见
				const yBack = y + (sim.mouthGape * 0.07 + tornMask * 0.025) * rimFade * spanBell;

				fPos[idx] = x;
				fPos[idx + 1] = yFront;
				fPos[idx + 2] = zFront;

				bPos[idx] = x;
				bPos[idx + 1] = yBack;
				bPos[idx + 2] = zBack;
			}
		}

		if (gl) {
			recomputeAndUploadNormals(gl, frontMesh);
			recomputeAndUploadNormals(gl, backMesh);
		}
	};

	const updateStripGeometry = (dt: number) => {
		const stepDt = clamp(dt, 0.004, 0.025);
		const pivotCol = clamp(
			sim.tearDir === 1
				? Math.floor(sim.tearProgress * COLS)
				: Math.ceil((1 - sim.tearProgress) * COLS),
			0,
			COLS,
		);
		const pivotX = (pivotCol / COLS - 0.5) * PACK_W;

		if (sim.stripDetached) {
			// 脱离后的 3D 抛物线旋转飞离
			sim.stripVelY -= 4.2 * stepDt;
			const damp = 0.96 ** (stepDt * 60);
			sim.stripVelX *= damp;
			sim.stripVelY *= damp;
			sim.stripVelZ *= damp;

			let cx = 0;
			let cy = 0;
			for (let c = 0; c <= COLS; c++) {
				cx += stripNodes[c].x;
				cy += stripNodes[c].y;
			}
			cx /= COLS + 1;
			cy /= COLS + 1;

			const rot = sim.stripSpin * stepDt;
			const cosR = Math.cos(rot);
			const sinR = Math.sin(rot);
			for (let c = 0; c <= COLS; c++) {
				const node = stripNodes[c];
				const rx = node.x - cx;
				const ry = node.y - cy;
				node.x = cx + (rx * cosR - ry * sinR) + sim.stripVelX * stepDt;
				node.y = Math.max(-3.6, cy + (rx * sinR + ry * cosR) + sim.stripVelY * stepDt);
				node.z = lerp(node.z + sim.stripVelZ * stepDt, -0.3, stepDt * 1.4);
				node.twist += sim.stripSpin * stepDt * 0.25;
			}
		} else {
			const activePull = sim.yielded && (sim.dragMode === "tear" || sim.autoRip !== null);
			let targetPitch = 0.34;
			let targetYaw = 0.48;
			let targetCurl = 0.28;
			if (activePull) {
				if (sim.dragMode === "tear") {
					const gx = (sim.dragWorldX - pivotX) * sim.tearDir;
					const gy = sim.dragWorldY - STRIP_CY;
					targetPitch = clamp(
						Math.atan2(gy, Math.max(0.28, gx + 0.35)) * 0.65 + 0.28,
						0.04,
						0.72,
					);
					targetYaw = clamp(0.42 + sim.tearProgress * 0.22, 0.34, 0.68);
					targetCurl = clamp(0.26 - clamp(gx * 0.1, 0, 0.14), 0.12, 0.34);
				} else {
					targetPitch = 0.38 + Math.sin(sim.tearProgress * Math.PI) * 0.1;
					targetYaw = 0.46;
					targetCurl = 0.26;
				}
			} else if (sim.yielded) {
				targetPitch = 0.28 + clamp(sim.pullAngleY * 0.18, -0.04, 0.14);
				targetYaw = 0.54;
				targetCurl = 0.34;
			}

			const k = activePull ? 190 : 120;
			const d = activePull ? 20 : 14;
			sim.stripPitchVel +=
				((targetPitch - sim.stripPitch) * k - sim.stripPitchVel * d) * stepDt;
			sim.stripPitch += sim.stripPitchVel * stepDt;
			sim.stripYawVel += ((targetYaw - sim.stripYaw) * k - sim.stripYawVel * d) * stepDt;
			sim.stripYaw += sim.stripYawVel * stepDt;
			sim.stripCurlVel += ((targetCurl - sim.stripCurl) * k - sim.stripCurlVel * d) * stepDt;
			sim.stripCurl += sim.stripCurlVel * stepDt;

			for (let c = 0; c <= COLS; c++) {
				const torn = sim.yielded && (sim.tearDir === 1 ? c < pivotCol : c > pivotCol);
				if (!torn) {
					let x = (c / COLS - 0.5) * PACK_W;
					let y = STRIP_CY;
					let z = 0.016;
					if (sim.pinchTension > 0.01 && !sim.yielded) {
						const frac = sim.tearDir === 1 ? c / COLS : (COLS - c) / COLS;
						const pull = Math.exp(-frac * 5.2);
						x += sim.tearDir * 0.16 * sim.pinchTension * pull;
						y += (0.04 + sim.pullAngleY * 0.12) * sim.pinchTension * pull;
						z += 0.11 * sim.pinchTension * pull;
					}
					stripNodes[c].x = x;
					stripNodes[c].y = y;
					stripNodes[c].z = z;
					stripNodes[c].twist = lerp(stripNodes[c].twist, 0, 0.35);
				}
			}

			// 已撕开部分沿 3D 螺旋卷曲向前翘起，露出褶皱银色铝箔底面
			if (sim.yielded) {
				let gx = pivotX;
				let gy = STRIP_CY;
				let gz = 0.026;
				const stepDir = sim.tearDir === 1 ? -1 : 1;
				const count = sim.tearDir === 1 ? pivotCol : COLS - pivotCol;
				for (let s = 1; s <= count; s++) {
					const c = pivotCol + stepDir * s;
					const arc = s * COL_DX;
					const w = s / Math.max(1, count);
					const ramp = smoothstep(0, 0.2, arc);
					const pitch = sim.stripPitch * ramp - arc * sim.stripCurl * 0.44;
					const yaw = sim.stripYaw * (0.55 + 0.45 * ramp) + arc * sim.stripCurl * 0.26;
					const cp = Math.cos(pitch);
					gx += sim.tearDir * cp * Math.cos(yaw) * COL_DX;
					gy += Math.sin(pitch) * COL_DX;
					gz += cp * Math.sin(yaw) * COL_DX;
					stripNodes[c].x = gx;
					stripNodes[c].y = gy;
					stripNodes[c].z = gz;
					const tw = -sim.tearDir * (0.16 + smoothstep(0, 0.9, w) * 0.24);
					stripNodes[c].twist = lerp(stripNodes[c].twist, tw, Math.min(1, stepDt * 14));
				}
			}
		}

		// 将 1D 螺旋骨架展开为 42×8 3D 铝箔丝带网格
		const sPos = stripMesh.positions;
		for (let c = 0; c <= COLS; c++) {
			const cur = stripNodes[c];
			const prev = stripNodes[Math.max(0, c - 1)];
			const next = stripNodes[Math.min(COLS, c + 1)];
			let tx = next.x - prev.x;
			let ty = next.y - prev.y;
			let tz = next.z - prev.z;
			const tLen = Math.hypot(tx, ty, tz) || 1;
			tx /= tLen;
			ty /= tLen;
			tz /= tLen;

			let ux = -ty * 0.35;
			let uy = 1;
			let uz = 0;
			const dotTU = ux * tx + uy * ty + uz * tz;
			ux -= dotTU * tx;
			uy -= dotTU * ty;
			uz -= dotTU * tz;
			const uLen = Math.hypot(ux, uy, uz) || 1;
			ux /= uLen;
			uy /= uLen;
			uz /= uLen;

			const bx = ty * uz - tz * uy;
			const by = tz * ux - tx * uz;
			const bz = tx * uy - ty * ux;

			const ct = Math.cos(cur.twist);
			const st = Math.sin(cur.twist);
			const vx = ux * ct + bx * st;
			const vy = uy * ct + by * st;
			const vz = uz * ct + bz * st;

			for (let r = 0; r <= STRIP_ROWS; r++) {
				let off = (r / STRIP_ROWS - 0.5) * STRIP_H;
				if (r === STRIP_ROWS && c % 2 === 1) off -= 0.046;
				if (r === 0) off += JAGGED_TEAR[c];
				const idx = (r * (COLS + 1) + c) * 3;
				sPos[idx] = cur.x + vx * off;
				sPos[idx + 1] = cur.y + vy * off;
				sPos[idx + 2] = cur.z + vz * off;
			}
		}

		if (gl) {
			recomputeAndUploadNormals(gl, stripMesh);
		}
	};

	let disposed = false;
	let rafId = 0;
	let lastTime = performance.now();
	let currentCoverUrl = "";
	let currentPeekUrl = "";
	let currentSublabel = "";
	let loadedCoverImg: HTMLImageElement | null = null;

	const refreshCoverTexture = () => {
		if (!gl || disposed) return;
		uploadCanvasTex(gl, coverTex, composePackCoverCanvas(loadedCoverImg, currentSublabel));
	};

	const setAssets = (coverUrl: string, peekUrl: string, sublabel: string) => {
		if (disposed) return;
		const subChanged = sublabel !== currentSublabel;
		currentSublabel = sublabel;

		if (coverUrl && coverUrl !== currentCoverUrl) {
			currentCoverUrl = coverUrl;
			const img = new Image();
			if (/^https?:\/\//i.test(coverUrl) && !coverUrl.startsWith(window.location.origin)) {
				img.crossOrigin = "anonymous";
			}
			img.onload = () => {
				if (disposed || coverUrl !== currentCoverUrl) return;
				loadedCoverImg = img;
				refreshCoverTexture();
			};
			img.src = coverUrl;
		} else if (subChanged) {
			refreshCoverTexture();
		}

		if (peekUrl && peekUrl !== currentPeekUrl) {
			currentPeekUrl = peekUrl;
			const img = new Image();
			if (/^https?:\/\//i.test(peekUrl) && !peekUrl.startsWith(window.location.origin)) {
				img.crossOrigin = "anonymous";
			}
			img.onload = () => {
				if (disposed || peekUrl !== currentPeekUrl || !gl) return;
				try {
					uploadCanvasTex(gl, cardTex, img, false);
				} catch {
					// 跨域无 CORS 图静默保留占位色
				}
			};
			img.src = peekUrl;
		}
	};

	const resize = (width: number, height: number) => {
		if (disposed || !gl) return;
		sim.width = Math.max(1, width);
		sim.height = Math.max(1, height);
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		const pw = Math.round(sim.width * dpr);
		const ph = Math.round(sim.height * dpr);
		if (canvas.width !== pw || canvas.height !== ph) {
			canvas.width = pw;
			canvas.height = ph;
		}
		gl.viewport(0, 0, canvas.width, canvas.height);
		const aspect = sim.width / sim.height;
		sim.camZ = Math.max(8.2, 5.4 / Math.max(0.55, aspect));
	};

	const renderFrame = (now: number) => {
		if (disposed || !gl) return;
		const dt = clamp((now - lastTime) / 1000, 0.001, 0.045);
		lastTime = now;
		sim.time += dt;

		// 1) 自动撕包脚本推进
		if (sim.autoRip) {
			const t = clamp((sim.time - sim.autoRip.startedAt) / sim.autoRip.span, 0, 1);
			if (!sim.yielded) {
				sim.pinchTension = smoothstep(0, 0.22, t);
				if (t >= 0.22) {
					sim.yielded = true;
					sim.pinchTension = 0;
					sim.recoilKick = 0.85;
					setBeat("tearing");
					callbacks.onRipYield?.();
				}
			}
			if (sim.yielded) {
				const k = clamp((t - 0.22) / 0.78, 0, 1);
				sim.tearProgress = Math.max(
					sim.tearProgress,
					0.02 + 0.98 * (0.5 * k + 0.5 * smoothstep(0, 1, k)),
				);
				if (!sim.exhaled && sim.tearProgress > 0.16) sim.exhaled = true;
			}
			if (t >= 1) {
				sim.autoExtractAfterTear = sim.autoRip.autoExtract;
				sim.autoRip = null;
				detachStrip(1.3);
			}
		}

		// 2) 自动停顿后自动抽出卡堆
		if (sim.autoExtractAt >= 0 && sim.time >= sim.autoExtractAt && sim.beat === "mouth") {
			startExtractToEnd();
		}
		if (sim.autoExtractAnim) {
			const t = clamp(
				(sim.time - sim.autoExtractAnim.startedAt) / sim.autoExtractAnim.span,
				0,
				1,
			);
			sim.cardExtractTarget = lerp(sim.autoExtractAnim.from, 1.0, smoothstep(0, 1, t));
			if (t >= 1) {
				sim.autoExtractAnim = null;
			}
		}

		sim.cardExtract = lerp(sim.cardExtract, sim.cardExtractTarget, Math.min(1, dt * 8.5));
		if (sim.beat === "extracting" && sim.cardExtract >= 0.96 && !sim.extractDoneNotified) {
			sim.extractDoneNotified = true;
			setBeat("done");
			callbacks.onExtracted?.();
		}

		// 3) 呼吸微动 + 鼠标 3D 倾斜弹簧
		const idle = sim.dragMode ? 0 : Math.sin(sim.time * 1.45) * 0.12;
		const targetTx = clamp(sim.pointerX * 1.15 + idle, -1, 1);
		const targetTy = clamp(sim.pointerY + idle * 0.35, -1, 1);
		const tiltK = 1 - Math.exp(-8.5 * dt);
		sim.tiltX += (targetTx - sim.tiltX) * tiltK;
		sim.tiltY += (targetTy - sim.tiltY) * tiltK;

		updateBodyGeometry(dt);
		updateStripGeometry(dt);

		// 4) 矩阵计算
		const aspect = sim.width / Math.max(1, sim.height);
		const proj = mat4Perspective((31 * Math.PI) / 180, aspect, 0.1, 45);
		const view = mat4LookAt(0, 0.08, sim.camZ, 0, -0.02, 0);

		const recoilX = sim.tearDir * Math.sin(sim.recoilKick * Math.PI) * 0.08;
		const strainRz = sim.yielded ? 0 : -sim.tearDir * sim.pinchTension * 0.05;
		const dropA = smoothstep(0.42, 0.96, sim.cardExtract);
		const fadeOut = smoothstep(0.76, 1.0, sim.cardExtract);

		const rootM = mat4TRS(
			recoilX,
			0,
			0,
			-sim.tiltY * 0.18 * (1 - fadeOut * 0.6),
			sim.tiltX * 0.28 * (1 - fadeOut * 0.6),
			strainRz + sim.tiltX * 0.025,
			1,
		);

		// 袋身抽出后向下滑出画面并渐隐
		const sleeveDropY = -dropA * 4.8;
		const sleevePitch = sim.mouthGape * (1 - fadeOut) * 0.11;
		const sleeveM = mat4Mul(
			rootM,
			mat4TRS(
				0,
				sleeveDropY,
				sleeveDropY * Math.tan(sleevePitch) - 0.55 * fadeOut,
				sleevePitch,
				0,
				0,
				lerp(1, 0.72, fadeOut),
			),
		);
		const sleeveOpacity = clamp(1 - fadeOut * 1.25, 0, 1);

		// 5) 开始绘制透明背景 3D 场景
		gl.enable(gl.DEPTH_TEST);
		gl.depthFunc(gl.LEQUAL);
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
		gl.clearColor(0, 0, 0, 0);
		gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

		// A) 地面柔和椭圆投影
		// biome-ignore lint/correctness/useHookAtTopLevel: WebGL2RenderingContext.useProgram 不是 React Hook
		gl.useProgram(shadowProg);
		gl.depthMask(false);
		const shadowM = mat4Translate(0, -2.06 + dropA * 0.18, -0.4);
		gl.uniformMatrix4fv(sLoc.proj, false, proj);
		gl.uniformMatrix4fv(sLoc.view, false, view);
		gl.uniformMatrix4fv(sLoc.model, false, shadowM);
		gl.uniform1f(sLoc.opacity, 1.0 - fadeOut * 0.35);
		gl.bindVertexArray(shadowVao);
		gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
		gl.depthMask(true);

		// B) 袋内 7 层彩虹金属厚边圆角卡堆（仅在撕裂露出或抽出阶段可见）
		const showCards = sim.tearProgress > 0.1 || sim.stripDetached || sim.cardExtract > 0.02;
		if (showCards) {
			// biome-ignore lint/correctness/useHookAtTopLevel: WebGL2RenderingContext.useProgram 不是 React Hook
			gl.useProgram(cardProg);
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, cardTex);
			gl.uniformMatrix4fv(cLoc.proj, false, proj);
			gl.uniformMatrix4fv(cLoc.view, false, view);
			gl.uniform1i(cLoc.tex, 0);
			gl.uniform2f(cLoc.angle, sim.tiltX, sim.tiltY);
			gl.uniform1f(cLoc.opacity, 1.0);

			// 撕开停在银口时 cardExtract=0.34 → 清晰高出锯齿撕口探出 9 层彩虹金属圆角厚边 + 首张卡顶部插画！
			const extractLift =
				lerp(0.04, 0.74, clamp(sim.cardExtract / 0.72, 0, 1)) - dropA * 0.64;
			const extractScale = lerp(0.98, 1.06, dropA);

			for (let i = CARD_STACK_COUNT - 1; i >= 0; i--) {
				const stepY = sim.stripDetached ? 0.032 : 0.01;
				const cy = extractLift + i * stepY;
				const cz = 0.024 - i * 0.01 + dropA * 0.32;
				const fanX =
					dropA * (i === 0 ? 0 : i % 2 === 1 ? 0.055 : -0.055) * Math.min(1, i * 0.42);
				const fanRz = dropA * (i === 0 ? 0 : i % 2 === 1 ? -0.026 : 0.026);
				const cardM = mat4Mul(rootM, mat4TRS(fanX, cy, cz, 0, 0, fanRz, extractScale));
				gl.uniformMatrix4fv(cLoc.model, false, cardM);
				gl.uniform1f(cLoc.idx, i);

				// 外圈厚边环带
				gl.uniform1f(cLoc.isEdge, 1.0);
				gl.bindVertexArray(cardGeo.edgeVao);
				gl.drawElements(gl.TRIANGLES, cardGeo.edgeCount, gl.UNSIGNED_SHORT, 0);

				// 第 0 张绘制真实卡面插画，后方 8 张绘制带细分隔线的金属彩虹顶缘，叠层质感一目了然
				gl.uniform1f(cLoc.isEdge, i === 0 ? 0.0 : 2.0);
				gl.bindVertexArray(cardGeo.faceVao);
				gl.drawElements(gl.TRIANGLES, cardGeo.faceCount, gl.UNSIGNED_SHORT, 0);
			}
		}

		// C) 鼓胀铝箔袋身（后壁内侧银箔 + 后壁外侧 + 前壁双面印刷/银箔）与 3D 卷曲撕拉条
		if (sleeveOpacity > 0.01) {
			// biome-ignore lint/correctness/useHookAtTopLevel: WebGL2RenderingContext.useProgram 不是 React Hook
			gl.useProgram(foilProg);
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, coverTex);
			gl.activeTexture(gl.TEXTURE1);
			gl.bindTexture(gl.TEXTURE_2D, outerNormTex);
			gl.activeTexture(gl.TEXTURE2);
			gl.bindTexture(gl.TEXTURE_2D, crinkleNormTex);

			gl.uniformMatrix4fv(fLoc.proj, false, proj);
			gl.uniformMatrix4fv(fLoc.view, false, view);
			gl.uniformMatrix4fv(fLoc.model, false, sleeveM);
			gl.uniform1i(fLoc.cover, 0);
			gl.uniform1i(fLoc.outerN, 1);
			gl.uniform1i(fLoc.crinkleN, 2);
			gl.uniform3f(fLoc.camPos, 0, 0.08, sim.camZ);
			gl.uniform1f(fLoc.opacity, sleeveOpacity);

			// 背面内侧（褶皱金属银箔，朝向镜头形成银色开口内壁）
			gl.enable(gl.CULL_FACE);
			gl.cullFace(gl.BACK);
			gl.uniform1i(fLoc.mode, 2);
			gl.bindVertexArray(backMesh.vao);
			gl.drawElements(gl.TRIANGLES, backMesh.indices.length, gl.UNSIGNED_SHORT, 0);

			// 背面外侧
			gl.cullFace(gl.FRONT);
			gl.uniform1i(fLoc.mode, 1);
			gl.drawElements(gl.TRIANGLES, backMesh.indices.length, gl.UNSIGNED_SHORT, 0);

			// 前壁双面渲染（正面为高光封面，背面外翻露出褶皱银色铝箔）
			gl.disable(gl.CULL_FACE);
			gl.uniform1i(fLoc.mode, 0);
			gl.bindVertexArray(frontMesh.vao);
			gl.drawElements(gl.TRIANGLES, frontMesh.indices.length, gl.UNSIGNED_SHORT, 0);

			// 顶部 3D 卷曲/抛飞铝箔撕拉条（脱离后仍继续旋转翻滚直到飞出画外）
			const stripVisible = !sim.stripDetached || Math.abs(stripNodes[0].x) < 6.5;
			if (stripVisible && fadeOut < 0.7) {
				gl.uniform1i(fLoc.mode, 0);
				gl.bindVertexArray(stripMesh.vao);
				gl.drawElements(gl.TRIANGLES, stripMesh.indices.length, gl.UNSIGNED_SHORT, 0);
			}
		}

		gl.bindVertexArray(null);
		rafId = window.requestAnimationFrame(renderFrame);
	};

	rafId = window.requestAnimationFrame(renderFrame);

	const pointerDown = (nx: number, ny: number, clientX: number, clientY: number) => {
		const [wx, wy] = ndcToWorldXY(nx, ny);
		sim.pointerX = nx;
		sim.pointerY = ny;
		sim.dragStartClientX = clientX;
		sim.dragStartClientY = clientY;
		sim.dragMovedPx = 0;
		sim.dragWorldX = wx;
		sim.dragWorldY = wy;

		// Beat 2（银色开口半探出卡堆）：点击或向上拉出卡堆
		if (sim.stripDetached && sim.cardExtract < 0.76) {
			if (Math.abs(wx) < 1.45 && wy > TEAR_Y - 1.2 && wy < TEAR_Y + 1.9) {
				sim.autoExtractAt = -1;
				sim.dragMode = "draw";
				return "draw";
			}
			return null;
		}

		// Beat 1（未撕开）：点顶部撕拉带进入撕包，点袋肚产生按压鼓胀手感
		if (!sim.stripDetached && !sim.autoRip) {
			if (wy > TEAR_Y - 0.55 && wy < TEAR_Y + 1.05 && Math.abs(wx) < PACK_W * 0.75) {
				sim.dragMode = "tear";
				if (!sim.yielded) {
					sim.tearDir = wx > PACK_W * 0.08 ? -1 : 1;
				}
				return "tear";
			}
			if (Math.abs(wx) < PACK_W * 0.56 && wy > -PACK_H * 0.52 && wy < TEAR_Y - 0.1) {
				sim.dragMode = "belly";
				sim.pressingBelly = true;
				sim.bellyU = clamp(wx / PACK_W + 0.5, 0.08, 0.92);
				sim.bellyV = clamp(wy / PACK_H + 0.5, 0.1, TEAR_V - 0.05);
				return "belly";
			}
		}

		return null;
	};

	const pointerMove = (nx: number, ny: number, clientX: number, clientY: number) => {
		sim.pointerX = nx;
		sim.pointerY = ny;
		const [wx, wy] = ndcToWorldXY(nx, ny);
		sim.dragWorldX = wx;
		sim.dragWorldY = wy;
		if (!sim.dragMode) return;

		const dx = clientX - sim.dragStartClientX;
		const dy = clientY - sim.dragStartClientY;
		sim.dragMovedPx = Math.max(sim.dragMovedPx, Math.hypot(dx, dy));

		if (sim.dragMode === "belly") {
			sim.bellyU = clamp(wx / PACK_W + 0.5, 0.08, 0.92);
			sim.bellyV = clamp(wy / PACK_H + 0.5, 0.1, TEAR_V - 0.05);
			return;
		}

		if (sim.dragMode === "tear") {
			const directedDx = dx * sim.tearDir;
			sim.pullAngleY = clamp(-dy / 180, -0.6, 0.75);
			if (!sim.yielded) {
				sim.pinchTension = clamp(directedDx / 26, 0, 1.05);
				if (sim.pinchTension >= 1) {
					sim.yielded = true;
					sim.recoilKick = 1.0;
					sim.tearProgress = 0.06;
					setBeat("tearing");
					callbacks.onRipYield?.();
				}
			} else if (!sim.stripDetached) {
				const startX = sim.tearDir === 1 ? -PACK_W * 0.5 : PACK_W * 0.5;
				const prog = clamp(((wx - startX) * sim.tearDir) / PACK_W, 0, 1);
				sim.tearProgress = Math.max(sim.tearProgress, prog);
				if (!sim.exhaled && sim.tearProgress >= 0.16) sim.exhaled = true;
				if (sim.tearProgress >= 0.88) {
					sim.dragMode = null;
					detachStrip(1.1);
				}
			}
			return;
		}

		if (sim.dragMode === "draw") {
			const pullUp = -dy;
			const nextExtract = clamp(0.34 + pullUp / 185, 0.28, 1.0);
			if (
				Math.abs(nextExtract - sim.cardExtractTarget) > 0.04 &&
				sim.time - sim.lastSlideSoundAt > 0.22
			) {
				sim.lastSlideSoundAt = sim.time;
				callbacks.onCardSlide?.();
			}
			sim.cardExtractTarget = nextExtract;
			if (nextExtract >= 0.78) {
				startExtractToEnd();
			}
		}
	};

	const pointerUp = (cancelled: boolean) => {
		const mode = sim.dragMode;
		sim.dragMode = null;
		sim.pressingBelly = false;
		if (!mode) return;

		const isClick = !cancelled && sim.dragMovedPx < 12;

		if (mode === "tear") {
			if (isClick && !sim.stripDetached) {
				triggerAutoRip(sim.autoExtractAfterTear);
				return;
			}
			if (!sim.yielded) {
				sim.pinchTension = 0;
			} else if (!sim.stripDetached && sim.tearProgress > 0.52 && !cancelled) {
				// 撕过半程松手顺势自动扯断
				detachStrip(0.9);
			}
			return;
		}

		if (mode === "belly") {
			if (isClick && !sim.stripDetached) {
				triggerAutoRip(sim.autoExtractAfterTear);
			}
			return;
		}

		if (mode === "draw") {
			if (isClick || (!cancelled && sim.cardExtractTarget >= 0.55)) {
				startExtractToEnd();
			} else {
				// 拉出不足半程或取消：柔和弹回银口半探出态
				sim.cardExtractTarget = 0.34;
			}
		}
	};

	const triggerAutoRip = (autoExtract: boolean) => {
		if (sim.stripDetached || sim.autoRip) {
			if (sim.beat === "mouth") startExtractToEnd();
			return;
		}
		sim.autoExtractAfterTear = autoExtract;
		sim.tearDir = 1;
		sim.autoRip = {
			startedAt: sim.time,
			span: 0.76,
			autoExtract,
		};
	};

	const triggerExtract = () => {
		if (sim.beat === "mouth") {
			startExtractToEnd();
		} else if (!sim.stripDetached) {
			triggerAutoRip(true);
		}
	};

	const setAutoExtractAfterTear = (autoExtract: boolean) => {
		sim.autoExtractAfterTear = autoExtract;
	};

	const setPointerNDC = (nx: number, ny: number) => {
		sim.pointerX = nx;
		sim.pointerY = ny;
	};

	const getSnapshot = (): PackSimSnapshot => ({
		beat: sim.beat,
		tearProgress: sim.tearProgress,
		cardExtract: sim.cardExtract,
		stripDetached: sim.stripDetached,
	});

	const dispose = () => {
		disposed = true;
		window.cancelAnimationFrame(rafId);
		if (!gl) return;
		gl.deleteTexture(coverTex);
		gl.deleteTexture(outerNormTex);
		gl.deleteTexture(crinkleNormTex);
		gl.deleteTexture(cardTex);
		gl.deleteProgram(foilProg);
		gl.deleteProgram(cardProg);
		gl.deleteProgram(shadowProg);
		gl = null;
	};

	return {
		setAssets,
		setAutoExtractAfterTear,
		resize,
		setPointerNDC,
		pointerDown,
		pointerMove,
		pointerUp,
		triggerAutoRip,
		triggerExtract,
		getSnapshot,
		dispose,
	};
}
