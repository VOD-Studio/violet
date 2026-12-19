/**
 * 零外部依赖 WebGL2 3D 铝箔卡包 + 立体卡堆翻切 + 自动 3D CoverFlow 演出统一渲染引擎（120fps）。
 *
 * 完整串联整套收藏拆包体验于同一 3D 场景中（绝无跨组件切换闪烁、跳变或抽后变卡）：
 * 1) Beat 1（sealed / tearing）：挺拔鼓胀枕形铝箔袋身（42×44 双面网格），支持袋肚按压回弹、
 *    顶部粉红撕拉带张力波纹、断裂回弹、3D 螺旋卷曲露出褶皱银色内壁并旋转抛飞；
 * 2) Beat 2（mouth）：锯齿银色铝箔开口自然外翻张开，露出袋内真实预封装的 N 张圆角厚边彩虹卡堆；
 * 3) Beat 3 Manual（deck）：抽出卡堆时铝箔袋顺滑下落，同一套 3D 卡片无缝平滑舒展为手握错落卡堆，
 *    每张卡带真分层遮挡视差（art + zones + distant）、全息炫彩厚边与细腻铭牌，支持 3D 弧线绕后翻切（零冲屏）；
 * 4) Beat 3 Auto（carousel）：极速撕包后卡片无缝滑入 C² 连续 3D CoverFlow 立体回廊，
 *    丝滑加减速扫频并精准定格在中签卡，侧翼优雅退隐、主卡微倾炫光后无缝衔接 3D 评级保护壳。
 */

import { isVideoUrl } from "./card-scenes";

export type PackBeat = "sealed" | "tearing" | "mouth" | "extracting" | "deck" | "carousel" | "done";

export interface PackCardTextureSpec {
	id: string;
	title: string;
	badge: string;
	subtitle?: string;
	serial: string;
	imageUrl: string;
	zonesUrl?: string;
	distantUrl?: string;
	highlight?: boolean;
}

export interface PackSimSnapshot {
	beat: PackBeat;
	tearProgress: number;
	cardExtract: number;
	stripDetached: boolean;
	remaining: number;
}

export interface PackWebGLCallbacks {
	onBeatChange?: (beat: PackBeat) => void;
	onRipYield?: () => void;
	onStripDetach?: () => void;
	onCardSlide?: () => void;
	onCardFlick?: (remaining: number) => void;
	onCarouselTick?: () => void;
	onComplete?: () => void;
}

// 卡包与卡片世界坐标比例（与实拍潮玩铝箔盲包 & 收藏卡一致）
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

const CARD_W = 1.86;
const CARD_H = 2.62;
const CARD_CORNER = 0.105;

// 手握 3D 错落卡堆有机偏移（源自实拍手感，自然微偏不呆板）
const DECK_OFF_X = [0, 0.068, -0.074, 0.084, -0.086, 0.062, -0.058] as const;
const DECK_OFF_Y = [0, -0.032, -0.06, -0.078, -0.096, -0.114, -0.132] as const;
const DECK_ROT_Z = [0, -0.028, 0.028, -0.04, 0.042, -0.036, 0.032] as const;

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

// —— 4x4 列主序矩阵运算工具 ——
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

// —— 铝箔袋身 PBR 着色器（影棚五点柔光箱 + 外壁光泽塑膜 + 内壁褶皱金属银箔） ——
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
uniform int uMode; // 0 = 正面双面（背面为褶皱银箔），1 = 袋背外侧，2 = 袋背内侧银箔

vec3 studioEnv(vec3 R, float rough) {
  vec3 dir = normalize(R);
  float sharpness = mix(52.0, 5.5, rough);
  vec3 base = mix(vec3(0.30, 0.32, 0.36), vec3(0.62, 0.65, 0.70), dir.y * 0.5 + 0.5);
  float topBox = pow(max(0.0, dot(dir, normalize(vec3(-0.22, 0.72, 0.64)))), sharpness * 0.55);
  float leftStrip = pow(max(0.0, dot(dir, normalize(vec3(-0.78, 0.22, 0.58)))), sharpness * 1.15);
  float rightStrip = pow(max(0.0, dot(dir, normalize(vec3(0.76, 0.16, 0.62)))), sharpness * 1.25);
  float frontSoft = pow(max(0.0, dot(dir, normalize(vec3(-0.12, 0.18, 0.97)))), sharpness * 0.42);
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

  float ccFresnel = 0.08 + 0.92 * pow(1.0 - NoV, 3.6);
  vec3 clearcoat = studioEnv(R, 0.09) * ccFresnel * 0.72;

  vec3 H1 = normalize(L1 + V);
  float blinn = pow(max(0.0, dot(N, H1)), 52.0) * 0.28;

  vec3 color = diffuse + spec + clearcoat + vec3(blinn);
  color = (color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14);
  fragColor = vec4(clamp(color, 0.0, 1.0), uOpacity);
}`;

// —— 立体圆角收藏卡着色器（支持真分层遮挡视差 uArtTex+uZonesTex+uDistantTex + 全息彩虹厚边 + 渐显铭牌层） ——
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

uniform sampler2D uArtTex;
uniform sampler2D uZonesTex;
uniform sampler2D uDistantTex;
uniform sampler2D uHudTex;
uniform float uHasLayers;
uniform vec2 uAngle;
uniform float uTime;
uniform float uCardIdx;
uniform float uIsEdge;
uniform float uOpacity;
uniform float uHudAlpha;
uniform float uSpecial;
uniform float uFlash;
uniform float uDim;

float gauss(float t) {
  return exp(-t * t);
}

void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y);
  float v = dot(p, vec2(1.0, 0.51)) - 0.74 + uAngle.x * 0.95 - uAngle.y * 0.22 + uCardIdx * 0.08;
  vec3 iridescence = 0.56 + 0.44 * cos(vec3(0.4, 2.9, 5.1) + v * 10.5 + uAngle.y * 3.2);

  if (uIsEdge > 0.5) {
    // 卡片外圈彩虹全息金属厚边（清透细腻的金属折射，层间柔和分界）
    float rainbowPos = vUv.x * 1.65 + uAngle.x * 0.55 + uCardIdx * 0.05;
    vec3 rainbow = 0.55 + 0.45 * cos(vec3(0.2, 2.3, 4.4) + rainbowPos * 5.0);
    vec3 metal = mix(vec3(0.84, 0.88, 0.93), rainbow, 0.72) * (1.0 - uCardIdx * 0.025);
    fragColor = vec4(clamp(metal * (1.0 - uDim * 0.45), 0.0, 1.0), uOpacity);
    return;
  }

  // 真分层遮挡视差采样（与 ParallaxFoilCard 的 holo-webgl 同源，保证抽包与鉴赏体验高度一致）
  vec2 idleBreath = vec2(sin(uTime * 0.9 + uCardIdx), cos(uTime * 0.7 + uCardIdx)) * 0.035;
  vec2 viewDir = clamp(uAngle + idleBreath, vec2(-1.0), vec2(1.0));
  vec3 art;
  float rimBoost = 0.0;

  if (uHasLayers > 0.5) {
    vec2 baseUv = (p - 0.5) * 0.91 + 0.5;
    vec2 uvFar = clamp(baseUv - viewDir * vec2(0.028, 0.020), 0.004, 0.996);
    vec2 uvFg = clamp(baseUv + viewDir * vec2(0.020, 0.015), 0.004, 0.996);
    vec3 farCol = texture(uDistantTex, uvFar).rgb;
    vec3 zFg = texture(uZonesTex, uvFg).rgb;
    float fgMask = smoothstep(0.14, 0.84, zFg.r);
    vec3 fgCol = texture(uArtTex, uvFg).rgb;
    float shMask = smoothstep(0.18, 0.80, texture(uZonesTex, clamp(uvFg - viewDir * vec2(0.014, 0.010), 0.004, 0.996)).r);
    farCol *= mix(1.0, 0.84, shMask * (1.0 - fgMask));
    art = mix(farCol, fgCol, fgMask);
    rimBoost = zFg.g * clamp(length(viewDir), 0.0, 1.0);
  } else {
    vec2 baseUv = (p - 0.5) * 0.94 + 0.5;
    vec2 shiftUv = clamp(baseUv + viewDir * vec2(0.016, 0.012), 0.003, 0.997);
    art = texture(uArtTex, shiftUv).rgb;
  }

  // 全息炫彩扫光 + 压轴卡径向微雕反光 + 中签瞬闪
  float line = gauss((v + 0.08) * 12.0);
  vec2 radialUv = (p - vec2(0.52, 0.42)) * vec2(1.0, 1.41);
  float ridges = 0.5 + 0.5 * cos(length(radialUv) * 420.0 + radialUv.x * 12.0);
  float bloom = gauss(7.5 * (v - 0.22));
  float holoTerm = 0.075 * line + rimBoost * 0.14 + uSpecial * (ridges * 0.13 + 0.05) * bloom + 0.24 * uFlash * gauss(v * 2.8);
  vec3 face = art + iridescence * holoTerm * (1.0 - 0.78 * art) + vec3(0.28) * uFlash * gauss((v - 0.1) * 3.5);

  // 叠加清晰的成员铭牌与角标（在袋口探出态静默隐藏，抽出成型后平滑渐显）
  if (uHudAlpha > 0.01) {
    vec4 hud = texture(uHudTex, p);
    face = mix(face, hud.rgb, hud.a * uHudAlpha);
  }

  // 卡片圆角金属全息内框镶边
  vec2 s = abs((p - 0.5) * vec2(1.0, 1.409)) - vec2(0.443, 0.648);
  float d = 0.057 - (length(max(vec2(0.0), s)) + min(0.0, max(s.x, s.y)));
  vec3 metal = 0.52 + 0.38 * iridescence + 0.18 * cos(20.0 * v) + 0.28 * line;
  vec3 rim = mix(metal, vec3(0.04, 0.07, 0.11), smoothstep(0.008, 0.011, d));
  rim = mix(rim, metal, smoothstep(0.014, 0.016, d) * (1.0 - smoothstep(0.020, 0.022, d)));

  vec3 col = mix(rim, face, smoothstep(0.021, 0.023, d));
  col *= (1.0 - uDim * 0.42);
  fragColor = vec4(clamp(col, 0.0, 1.0), uOpacity);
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
  float d = exp(-dot(q * q, vec2(22.0, 40.0))) * 0.11 + exp(-dot(q * q, vec2(38.0, 185.0))) * 0.24;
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

/** 绘制圆角胶囊路径（兼容所有浏览器）。 */
function drawRoundedPill(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
	r: number,
) {
	const rr = Math.min(r, w * 0.5, h * 0.5);
	ctx.beginPath();
	ctx.moveTo(x + rr, y);
	ctx.lineTo(x + w - rr, y);
	ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
	ctx.lineTo(x + w, y + h - rr);
	ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
	ctx.lineTo(x + rr, y + h);
	ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
	ctx.lineTo(x, y + rr);
	ctx.quadraticCurveTo(x, y, x + rr, y);
	ctx.closePath();
}

/**
 * 为每张 3D 收藏卡生成透明高清铭牌 HUD 纹理（对齐 ParallaxFoilCard 的角标与底部铭牌排版）。
 * 与底层真分层视差分离渲染，角色移动时铭牌始终稳固锐利。
 */
function composeCardHudCanvas(card: PackCardTextureSpec): HTMLCanvasElement {
	const W = 512;
	const H = 720;
	const canvas = document.createElement("canvas");
	canvas.width = W;
	canvas.height = H;
	const ctx = canvas.getContext("2d");
	if (!ctx) return canvas;

	ctx.clearRect(0, 0, W, H);

	// 1) 顶部左右极简角标胶囊（#05 与 CARD 1/5 或 SSR）
	const padX = 28;
	const topY = 28;
	const pillH = 34;

	ctx.font = "600 18px ui-monospace, SFMono-Regular, Menlo, monospace";
	const serialText = `#${card.serial}`;
	const serialW = Math.max(62, ctx.measureText(serialText).width + 26);
	drawRoundedPill(ctx, padX, topY, serialW, pillH, 17);
	ctx.fillStyle = "rgba(18, 22, 30, 0.72)";
	ctx.fill();
	ctx.fillStyle = "#f8fafc";
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	ctx.fillText(serialText, padX + serialW * 0.5, topY + pillH * 0.5 + 1);

	if (card.badge) {
		ctx.font = "600 16px ui-monospace, SFMono-Regular, Menlo, monospace";
		const badgeText = card.badge.slice(0, 18);
		const badgeW = Math.max(84, ctx.measureText(badgeText).width + 28);
		const bx = W - padX - badgeW;
		drawRoundedPill(ctx, bx, topY, badgeW, pillH, 17);
		ctx.fillStyle = card.highlight ? "rgba(244, 63, 126, 0.92)" : "rgba(18, 22, 30, 0.72)";
		ctx.fill();
		ctx.fillStyle = "#ffffff";
		ctx.fillText(badgeText, bx + badgeW * 0.5, topY + pillH * 0.5 + 1);
	}

	// 2) 底部柔和通透暗角渐变 + 成员姓名与副标题
	const gradTop = H - 205;
	const botGrad = ctx.createLinearGradient(0, gradTop, 0, H);
	botGrad.addColorStop(0, "rgba(14, 18, 24, 0)");
	botGrad.addColorStop(0.55, "rgba(14, 18, 24, 0.62)");
	botGrad.addColorStop(1, "rgba(12, 15, 22, 0.94)");
	ctx.fillStyle = botGrad;
	ctx.fillRect(0, gradTop, W, H - gradTop);

	ctx.textAlign = "left";
	ctx.textBaseline = "alphabetic";
	if (card.subtitle) {
		ctx.font = "500 18px ui-monospace, SFMono-Regular, Menlo, sans-serif";
		ctx.fillStyle = "rgba(241, 245, 249, 0.80)";
		ctx.fillText(card.subtitle.slice(0, 22), 30, H - 76);
	}

	ctx.font =
		"700 42px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif";
	ctx.fillStyle = "#ffffff";
	ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
	ctx.shadowBlur = 8;
	ctx.fillText(card.title.slice(0, 14), 30, H - 30);
	ctx.shadowBlur = 0;

	return canvas;
}

/**
 * 合成带有金属锯齿封边 + 粉红条纹撕拉带 + 撕口三角缺口 + 底部星徽铭牌的高清铝箔盲包整面贴图。
 */
function composePackCoverCanvas(img: HTMLImageElement | null, sublabel: string): HTMLCanvasElement {
	const W = 768;
	const H = 1242;
	const canvas = document.createElement("canvas");
	canvas.width = W;
	canvas.height = H;
	const ctx = canvas.getContext("2d");
	if (!ctx) return canvas;

	const tearY = Math.round(H * (1 - TEAR_V));
	const botSeamY = Math.round(H * 0.938);

	ctx.fillStyle = "#161a24";
	ctx.fillRect(0, 0, W, H);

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

	ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
	ctx.lineWidth = 2;
	ctx.beginPath();
	ctx.moveTo(22, tearY + 28);
	ctx.lineTo(22, botSeamY - 28);
	ctx.moveTo(W - 22, tearY + 28);
	ctx.lineTo(W - 22, botSeamY - 28);
	ctx.stroke();

	const botOverlay = ctx.createLinearGradient(0, botSeamY - 220, 0, botSeamY);
	botOverlay.addColorStop(0, "rgba(14, 18, 26, 0)");
	botOverlay.addColorStop(0.6, "rgba(14, 18, 26, 0.62)");
	botOverlay.addColorStop(1, "rgba(12, 16, 24, 0.94)");
	ctx.fillStyle = botOverlay;
	ctx.fillRect(0, botSeamY - 220, W, 220);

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

	const bandTop = 44;
	const bandH = 74;
	const pg = ctx.createLinearGradient(0, bandTop, 0, bandTop + bandH);
	pg.addColorStop(0, "#ff7aa8");
	pg.addColorStop(0.5, "#ff4d8b");
	pg.addColorStop(1, "#e63977");
	ctx.fillStyle = pg;
	ctx.fillRect(0, bandTop, W, bandH);

	ctx.fillStyle = "rgba(255, 255, 255, 0.42)";
	for (let y = bandTop + 7; y < bandTop + bandH - 4; y += 9) {
		ctx.fillRect(0, y, W, 2.5);
	}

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

	drawMetalCrimp(bandTop + bandH, tearY - (bandTop + bandH) + 8);
	ctx.fillStyle = "#121620";
	ctx.fillRect(0, tearY - 2, W, 6);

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

function createSolidTex(
	gl: WebGL2RenderingContext,
	rgba: [number, number, number, number],
): WebGLTexture | null {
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

function uploadSourceTex(
	gl: WebGL2RenderingContext,
	tex: WebGLTexture,
	src: HTMLCanvasElement | HTMLImageElement | HTMLVideoElement,
	repeat = false,
) {
	gl.bindTexture(gl.TEXTURE_2D, tex);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
}

interface DeckCardGpuSlot {
	spec: PackCardTextureSpec;
	artTex: WebGLTexture;
	zonesTex: WebGLTexture;
	distantTex: WebGLTexture;
	hudTex: WebGLTexture;
	videoEl: HTMLVideoElement | null;
	zonesReady: boolean;
	distantReady: boolean;
}

interface FlyingDeckCard {
	idx: number;
	dir: 1 | -1;
	startX: number;
	startY: number;
	startZ: number;
	startRy: number;
	startRz: number;
	t: number;
}

export interface PackWebGLController {
	setAssets: (coverUrl: string, sublabel: string) => void;
	setDeck: (
		cards: readonly PackCardTextureSpec[],
		winnerIndex: number,
		drawFlow: "auto" | "manual",
	) => void;
	resize: (width: number, height: number) => void;
	setPointerNDC: (nx: number, ny: number) => void;
	pointerDown: (
		nx: number,
		ny: number,
		clientX: number,
		clientY: number,
	) => "tear" | "draw" | "belly" | "deck" | null;
	pointerMove: (nx: number, ny: number, clientX: number, clientY: number) => void;
	pointerUp: (cancelled: boolean) => void;
	triggerAutoRip: (autoFlow: boolean) => void;
	triggerExtract: () => void;
	triggerDeckNext: () => void;
	getSnapshot: () => PackSimSnapshot;
	dispose: () => void;
}

const coverImageCache = new Map<string, HTMLImageElement>();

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

	const shadowVao = gl.createVertexArray();
	const sPosBuf = gl.createBuffer();
	const sUvBuf = gl.createBuffer();
	const sIdxBuf = gl.createBuffer();
	if (!shadowVao || !sPosBuf || !sUvBuf || !sIdxBuf) return null;
	gl.bindVertexArray(shadowVao);
	gl.bindBuffer(gl.ARRAY_BUFFER, sPosBuf);
	gl.bufferData(
		gl.ARRAY_BUFFER,
		new Float32Array([-2.15, -0.36, 0, 2.15, -0.36, 0, 2.15, 0.36, 0, -2.15, 0.36, 0]),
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
	if (!coverTex || !outerNormTex || !crinkleNormTex) return null;

	uploadSourceTex(gl, coverTex, composePackCoverCanvas(null, ""));
	uploadSourceTex(gl, outerNormTex, createOuterFoilNormalCanvas(), false);
	uploadSourceTex(gl, crinkleNormTex, createCrinkleNormalCanvas(), true);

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
		art: gl.getUniformLocation(cardProg, "uArtTex"),
		zones: gl.getUniformLocation(cardProg, "uZonesTex"),
		distant: gl.getUniformLocation(cardProg, "uDistantTex"),
		hud: gl.getUniformLocation(cardProg, "uHudTex"),
		hasLayers: gl.getUniformLocation(cardProg, "uHasLayers"),
		angle: gl.getUniformLocation(cardProg, "uAngle"),
		time: gl.getUniformLocation(cardProg, "uTime"),
		idx: gl.getUniformLocation(cardProg, "uCardIdx"),
		isEdge: gl.getUniformLocation(cardProg, "uIsEdge"),
		opacity: gl.getUniformLocation(cardProg, "uOpacity"),
		hudAlpha: gl.getUniformLocation(cardProg, "uHudAlpha"),
		special: gl.getUniformLocation(cardProg, "uSpecial"),
		flash: gl.getUniformLocation(cardProg, "uFlash"),
		dim: gl.getUniformLocation(cardProg, "uDim"),
	};
	const sLoc = {
		proj: gl.getUniformLocation(shadowProg, "uProj"),
		view: gl.getUniformLocation(shadowProg, "uView"),
		model: gl.getUniformLocation(shadowProg, "uModel"),
		opacity: gl.getUniformLocation(shadowProg, "uOpacity"),
	};

	const stripNodes = Array.from({ length: COLS + 1 }, (_, c) => ({
		x: (c / COLS - 0.5) * PACK_W,
		y: STRIP_CY,
		z: 0.016,
		twist: 0,
	}));

	let deckSlots: DeckCardGpuSlot[] = [];
	let deckSignature = "";
	let deckLoadToken = 0;

	const sim = {
		time: 0,
		beat: "sealed" as PackBeat,
		drawFlow: "auto" as "auto" | "manual",
		winnerIndex: 0,
		pointerX: 0,
		pointerY: 0,
		tiltX: 0,
		tiltY: 0,
		// 袋肚按压
		pressingBelly: false,
		bellyPress: 0,
		bellyU: 0.5,
		bellyV: 0.45,
		// 撕包物理
		tearDir: 1 as 1 | -1,
		pinchTension: 0,
		yielded: false,
		recoilKick: 0,
		tearProgress: 0,
		exhaled: false,
		airPressure: 1,
		mouthGape: 0,
		pullAngleY: 0,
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
		// 卡堆抽出进度
		cardExtract: 0,
		cardExtractTarget: 0,
		// Beat 3 Manual：手握 3D 卡堆翻切态
		topCardIdx: 0,
		swipeX: 0,
		swipeY: 0,
		swipeTargetX: 0,
		swipeTargetY: 0,
		swipeVelX: 0,
		lastMoveClientX: 0,
		lastMoveTime: 0,
		flyingCards: [] as FlyingDeckCard[],
		deckWinnerAt: -1,
		// Beat 3 Auto：C² 连续 3D CoverFlow 立体回廊演出态
		carouselStartedAt: -1,
		carouselLastTick: 0,
		carouselScrollEnd: 0,
		// 压轴高亮炫光与完成锁
		chaseFlash: 0,
		completeNotified: false,
		// 拖拽交互状态
		dragMode: null as "tear" | "draw" | "belly" | "deck" | null,
		dragStartClientX: 0,
		dragStartClientY: 0,
		dragMovedPx: 0,
		dragWorldX: 0,
		dragWorldY: 0,
		lastSlideSoundAt: 0,
		// 自动剧本驱动器
		autoRip: null as { startedAt: number; span: number; autoFlow: boolean } | null,
		autoExtractAt: -1,
		autoExtractAnim: null as { startedAt: number; span: number; from: number } | null,
		width: 560,
		height: 540,
		camZ: 7.4,
	};

	const getRemainingCount = () => {
		const total = deckSlots.length;
		if (total <= 1) return 0;
		return Math.max(0, total - 1 - sim.topCardIdx);
	};

	const setBeat = (next: PackBeat) => {
		if (sim.beat === next) return;
		sim.beat = next;
		callbacks.onBeatChange?.(next);
	};

	const notifyCompleteOnce = () => {
		if (sim.completeNotified) return;
		sim.completeNotified = true;
		setBeat("done");
		callbacks.onComplete?.();
	};

	const enterDeckOrCarousel = () => {
		if (sim.beat === "deck" || sim.beat === "carousel" || sim.beat === "done") return;
		const total = deckSlots.length;
		if (total <= 1) {
			// 单张卡（如翻牌模式）：抽出后短暂炫光展示并衔接评级壳
			setBeat("deck");
			sim.chaseFlash = 1.0;
			sim.deckWinnerAt = sim.time + 0.36;
			return;
		}
		if (sim.drawFlow === "auto") {
			setBeat("carousel");
			sim.carouselStartedAt = sim.time;
			sim.carouselLastTick = 0;
			const loops = total <= 4 ? 3 : 2;
			sim.carouselScrollEnd = total * loops + clamp(sim.winnerIndex, 0, total - 1);
			return;
		}
		setBeat("deck");
		sim.topCardIdx = 0;
		callbacks.onCardFlick?.(getRemainingCount());
	};

	const startExtractToEnd = (fast = false) => {
		if (
			sim.beat === "extracting" ||
			sim.beat === "deck" ||
			sim.beat === "carousel" ||
			sim.beat === "done"
		) {
			return;
		}
		sim.autoExtractAt = -1;
		sim.dragMode = null;
		setBeat("extracting");
		callbacks.onCardSlide?.();
		sim.autoExtractAnim = {
			startedAt: sim.time,
			span: fast ? 0.44 : 0.56,
			from: sim.cardExtract,
		};
	};

	const detachStrip = (speedBoost = 1.0, fastAuto = false) => {
		if (sim.stripDetached) return;
		sim.stripDetached = true;
		sim.tearProgress = 1;
		sim.pinchTension = 0;
		sim.recoilKick = 0.72;
		sim.stripVelX = sim.tearDir * (4.1 + clamp(speedBoost, 0.3, 1.6) * 1.4);
		sim.stripVelY = 0.55 + clamp(sim.pullAngleY, -0.4, 0.35) * 0.5;
		sim.stripVelZ = 0.55;
		sim.stripSpin = -sim.tearDir * 4.2;
		sim.cardExtractTarget = 0.32;
		setBeat("mouth");
		callbacks.onStripDetach?.();

		if (sim.drawFlow === "auto") {
			sim.autoExtractAt = sim.time + (fastAuto ? 0.14 : 0.24);
		}
	};

	const flickTopDeckCard = (dir: 1 | -1) => {
		if (sim.beat !== "deck" || sim.completeNotified) return;
		const lastIdx = deckSlots.length - 1;
		if (sim.topCardIdx >= lastIdx) return;

		const curIdx = sim.topCardIdx;
		const absX = Math.abs(sim.swipeX);
		sim.flyingCards = sim.flyingCards.filter((f) => f.idx !== curIdx);
		sim.flyingCards.push({
			idx: curIdx,
			dir,
			startX: sim.swipeX,
			startY: sim.swipeY - absX * 0.03,
			startZ: 0.44 + Math.min(0.08, absX * 0.04),
			startRy: sim.swipeX * 0.16,
			startRz: -sim.swipeX * 0.065,
			t: 0,
		});

		sim.topCardIdx += 1;
		sim.swipeX = 0;
		sim.swipeY = 0;
		sim.swipeTargetX = 0;
		sim.swipeTargetY = 0;
		sim.swipeVelX = 0;

		const rem = getRemainingCount();
		callbacks.onCardFlick?.(rem);

		if (sim.topCardIdx >= lastIdx) {
			sim.chaseFlash = 1.0;
			sim.deckWinnerAt = sim.time + 0.44;
		}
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

				const topSeamTaper = sim.stripDetached
					? 1.0
					: smoothstep(TEAR_V + 0.002, TEAR_V - 0.055, v);
				const sideFin =
					0.072 *
					smoothstep(0, 0.049, Math.min(u, 1 - u)) *
					smoothstep(0.048, 0.082, v) *
					topSeamTaper;
				const openPocket = sim.stripDetached
					? 0.098 *
						smoothstep(0.025, 0.065, Math.min(u, 1 - u)) *
						smoothstep(0.06, 0.11, v)
					: 0;
				let zFront = Math.max(pillowZ(u, v, sim.airPressure) + sideFin, openPocket);
				let zBack = Math.min(-pillowZ(u, v, sim.airPressure) - sideFin, -openPocket);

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
	const createdAt = performance.now();
	let lastTime = createdAt;
	let currentCoverUrl = "";
	let currentSublabel = "";
	let loadedCoverImg: HTMLImageElement | null = null;
	let coverReady = false;

	const disposeDeckSlots = () => {
		for (const slot of deckSlots) {
			if (slot.videoEl) {
				slot.videoEl.pause();
				slot.videoEl.removeAttribute("src");
				slot.videoEl.load();
			}
			if (gl) {
				gl.deleteTexture(slot.artTex);
				gl.deleteTexture(slot.zonesTex);
				gl.deleteTexture(slot.distantTex);
				gl.deleteTexture(slot.hudTex);
			}
		}
		deckSlots = [];
	};

	const refreshCoverTexture = () => {
		if (!gl || disposed) return;
		uploadSourceTex(gl, coverTex, composePackCoverCanvas(loadedCoverImg, currentSublabel));
	};

	const setAssets = (coverUrl: string, sublabel: string) => {
		if (disposed) return;
		const subChanged = sublabel !== currentSublabel;
		currentSublabel = sublabel;

		if (!coverUrl) {
			coverReady = true;
			if (subChanged) refreshCoverTexture();
			return;
		}

		if (coverUrl !== currentCoverUrl) {
			currentCoverUrl = coverUrl;
			const cached = coverImageCache.get(coverUrl);
			if (cached?.complete && cached.naturalWidth > 0) {
				loadedCoverImg = cached;
				coverReady = true;
				refreshCoverTexture();
				return;
			}
			const img = new Image();
			if (/^https?:\/\//i.test(coverUrl) && !coverUrl.startsWith(window.location.origin)) {
				img.crossOrigin = "anonymous";
			}
			const applyLoaded = () => {
				if (disposed || coverUrl !== currentCoverUrl) return;
				coverImageCache.set(coverUrl, img);
				loadedCoverImg = img;
				coverReady = true;
				refreshCoverTexture();
			};
			img.onload = applyLoaded;
			img.onerror = () => {
				if (disposed || coverUrl !== currentCoverUrl) return;
				coverReady = true;
				refreshCoverTexture();
			};
			img.src = coverUrl;
			if (img.complete && img.naturalWidth > 0) {
				applyLoaded();
			}
		} else if (subChanged) {
			refreshCoverTexture();
		}
	};

	const loadImageIntoTex = (
		url: string,
		tex: WebGLTexture,
		token: number,
		onDone?: () => void,
	) => {
		const img = new Image();
		if (/^https?:\/\//i.test(url) && !url.startsWith(window.location.origin)) {
			img.crossOrigin = "anonymous";
		}
		img.onload = () => {
			if (disposed || token !== deckLoadToken || !gl) return;
			try {
				uploadSourceTex(gl, tex, img, false);
				onDone?.();
			} catch {
				// 跨域无 CORS 贴图安全跳过
			}
		};
		img.src = url;
	};

	const setDeck = (
		cards: readonly PackCardTextureSpec[],
		winnerIndex: number,
		drawFlow: "auto" | "manual",
	) => {
		if (disposed || !gl) return;
		sim.drawFlow = drawFlow;
		sim.winnerIndex = clamp(winnerIndex, 0, Math.max(0, cards.length - 1));

		const sig = cards
			.map((c) => `${c.id}|${c.imageUrl}|${c.zonesUrl ?? ""}|${c.title}|${c.badge}`)
			.join(";;");
		if (sig === deckSignature && deckSlots.length > 0) return;
		deckSignature = sig;

		const token = ++deckLoadToken;
		disposeDeckSlots();

		for (const card of cards) {
			const artTex = createSolidTex(gl, [28, 34, 48, 255]);
			const zonesTex = createSolidTex(gl, [255, 0, 0, 255]);
			const distantTex = createSolidTex(gl, [28, 34, 48, 255]);
			const hudTex = createSolidTex(gl, [0, 0, 0, 0]);
			if (!artTex || !zonesTex || !distantTex || !hudTex) continue;

			uploadSourceTex(gl, hudTex, composeCardHudCanvas(card), false);

			let videoEl: HTMLVideoElement | null = null;
			const slot: DeckCardGpuSlot = {
				spec: card,
				artTex,
				zonesTex,
				distantTex,
				hudTex,
				videoEl: null,
				zonesReady: false,
				distantReady: false,
			};

			if (isVideoUrl(card.imageUrl)) {
				videoEl = document.createElement("video");
				videoEl.src = card.imageUrl;
				videoEl.loop = true;
				videoEl.muted = true;
				videoEl.playsInline = true;
				videoEl.crossOrigin = "anonymous";
				videoEl.play().catch(() => {});
				slot.videoEl = videoEl;
			} else if (card.imageUrl) {
				loadImageIntoTex(card.imageUrl, artTex, token);
				if (card.zonesUrl && card.distantUrl) {
					loadImageIntoTex(card.zonesUrl, zonesTex, token, () => {
						slot.zonesReady = true;
					});
					loadImageIntoTex(card.distantUrl, distantTex, token, () => {
						slot.distantReady = true;
					});
				}
			}

			deckSlots.push(slot);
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
		sim.camZ = Math.max(7.2, 5.1 / Math.max(0.55, aspect));
	};

	interface CardDrawCommand {
		slot: DeckCardGpuSlot;
		cardIdx: number;
		x: number;
		y: number;
		z: number;
		rx: number;
		ry: number;
		rz: number;
		scale: number;
		opacity: number;
		dim: number;
		hudAlpha: number;
		angleX: number;
		angleY: number;
		special: number;
		flash: number;
	}

	const renderFrame = (now: number) => {
		if (disposed || !gl) return;
		const dt = clamp((now - lastTime) / 1000, 0.001, 0.045);
		lastTime = now;
		sim.time += dt;
		sim.chaseFlash = Math.max(0, sim.chaseFlash - dt * 1.9);

		// 1) 自动撕包推进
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
				const isAutoFlow = sim.autoRip.autoFlow;
				sim.autoRip = null;
				detachStrip(1.35, isAutoFlow);
			}
		}

		// 2) 银口停顿后自动抽出（自动抽卡模式）
		if (sim.autoExtractAt >= 0 && sim.time >= sim.autoExtractAt && sim.beat === "mouth") {
			startExtractToEnd(true);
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

		sim.cardExtract = lerp(sim.cardExtract, sim.cardExtractTarget, Math.min(1, dt * 9.0));
		if (sim.beat === "extracting" && sim.cardExtract >= 0.76) {
			enterDeckOrCarousel();
		}

		// 3) Beat 3 手动卡堆拖拽弹簧与飞行卡推进
		const swipeEase = sim.dragMode === "deck" ? 1 - Math.exp(-26 * dt) : 1 - Math.exp(-13 * dt);
		sim.swipeX += (sim.swipeTargetX - sim.swipeX) * swipeEase;
		sim.swipeY += (sim.swipeTargetY - sim.swipeY) * swipeEase;

		for (let i = sim.flyingCards.length - 1; i >= 0; i--) {
			sim.flyingCards[i].t += dt / 0.54;
			if (sim.flyingCards[i].t >= 1) {
				sim.flyingCards.splice(i, 1);
			}
		}

		if (sim.beat === "deck" && sim.deckWinnerAt >= 0 && sim.time >= sim.deckWinnerAt) {
			notifyCompleteOnce();
		}

		// 4) 柔和水平呼吸微摆 + 悬停 3D 视差倾斜（默认挺拔端正零下压）
		const inPack = sim.beat === "sealed" || sim.beat === "tearing" || sim.beat === "mouth";
		const idleX =
			sim.dragMode || sim.beat === "carousel" ? 0 : Math.sin(sim.time * 1.4) * 0.085;
		const targetTx = clamp(sim.pointerX * (inPack ? 1.0 : 0.95) + idleX, -1, 1);
		const targetTy = clamp(sim.pointerY * 0.85, -1, 1);
		const tiltK = 1 - Math.exp(-9.0 * dt);
		sim.tiltX += (targetTx - sim.tiltX) * tiltK;
		sim.tiltY += (targetTy - sim.tiltY) * tiltK;

		const dropA = smoothstep(0.36, 0.92, sim.cardExtract);
		const fadeOut = smoothstep(0.72, 1.0, sim.cardExtract);
		const sleeveOpacity = clamp(1 - fadeOut * 1.25, 0, 1);

		if (sleeveOpacity > 0.01) {
			updateBodyGeometry(dt);
			updateStripGeometry(dt);
		}

		// 5) 相机与根矩阵
		const aspect = sim.width / Math.max(1, sim.height);
		const proj = mat4Perspective((31 * Math.PI) / 180, aspect, 0.1, 45);
		const view = mat4LookAt(0, 0.01, sim.camZ, 0, -0.01, 0);

		const recoilX = sim.tearDir * Math.sin(sim.recoilKick * Math.PI) * 0.08;
		const strainRz = sim.yielded ? 0 : -sim.tearDir * sim.pinchTension * 0.05;
		const deckActiveFactor = smoothstep(0.5, 1.0, sim.cardExtract);
		const rootTiltScale = 1 - deckActiveFactor * 0.72;

		const rootM = mat4TRS(
			recoilX,
			0,
			0,
			-sim.tiltY * 0.14 * rootTiltScale,
			sim.tiltX * 0.24 * rootTiltScale,
			strainRz + sim.tiltX * 0.02 * rootTiltScale,
			1,
		);

		const sleeveDropY = -dropA * 5.2;
		const sleevePitch = sim.mouthGape * (1 - fadeOut) * 0.085;
		const sleeveM = mat4Mul(
			rootM,
			mat4TRS(
				0,
				sleeveDropY,
				sleeveDropY * Math.tan(sleevePitch) - 0.55 * fadeOut,
				sleevePitch,
				0,
				0,
				lerp(1, 0.74, fadeOut),
			),
		);

		gl.enable(gl.DEPTH_TEST);
		gl.depthFunc(gl.LEQUAL);
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
		gl.clearColor(0, 0, 0, 0);
		gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

		// 封面图首次冷加载期间短暂跳过绘制（上限 350ms），避免先闪出一帧无图空袋再突变为封面图
		if (!coverReady && now - createdAt < 350) {
			rafId = window.requestAnimationFrame(renderFrame);
			return;
		}

		// A) 地面柔和椭圆投影
		// biome-ignore lint/correctness/useHookAtTopLevel: WebGL2RenderingContext.useProgram 不是 React Hook
		gl.useProgram(shadowProg);
		gl.depthMask(false);
		const shadowY = lerp(-2.06, -1.68, deckActiveFactor);
		const shadowM = mat4Translate(0, shadowY, -0.4);
		gl.uniformMatrix4fv(sLoc.proj, false, proj);
		gl.uniformMatrix4fv(sLoc.view, false, view);
		gl.uniformMatrix4fv(sLoc.model, false, shadowM);
		gl.uniform1f(sLoc.opacity, 0.92);
		gl.bindVertexArray(shadowVao);
		gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
		gl.depthMask(true);

		// B) 计算并排序当前所有 3D 卡片的姿态
		const cardCount = deckSlots.length;
		const drawCmds: CardDrawCommand[] = [];

		if (sim.stripDetached && cardCount > 0) {
			const morphO = smoothstep(0.5, 1.0, sim.cardExtract);
			const hudAlpha = smoothstep(0.56, 0.9, sim.cardExtract);
			const cardRx = sleevePitch * (1 - morphO);
			const pouchLift = lerp(0.14, 0.62, clamp(sim.cardExtract / 0.7, 0, 1)) - dropA * 0.56;
			const stepY = 0.017;

			if (sim.beat === "carousel" && sim.carouselStartedAt >= 0) {
				// —— 自动抽卡专属：C² 连续 3D CoverFlow 立体回廊演出 ——
				const elapsed = sim.time - sim.carouselStartedAt;
				const SWEEP_SEC = 2.05;
				const LOCK_SEC = 0.64;
				const blendIn = smoothstep(0, 0.4, elapsed);
				const sweepP = clamp(elapsed / SWEEP_SEC, 0, 1);
				// C² 平滑非对称速度曲线：零加速度丝滑起步 → p=0.33 畅快巡航 → 末段 2~3 张卡细腻减速定格中签卡
				const inv = 1 - sweepP;
				const sweepEase = 1 - inv * inv * inv * (1 + 3 * sweepP);
				const scrollPos = sim.carouselScrollEnd * sweepEase;

				const curTick = Math.round(scrollPos);
				if (sweepP < 1 && curTick !== sim.carouselLastTick) {
					sim.carouselLastTick = curTick;
					callbacks.onCarouselTick?.();
				}

				const lockP =
					elapsed <= SWEEP_SEC
						? 0
						: smoothstep(0, 1, clamp((elapsed - SWEEP_SEC) / LOCK_SEC, 0, 1));
				if (elapsed >= SWEEP_SEC && sim.chaseFlash <= 0.01 && lockP < 0.15) {
					sim.chaseFlash = 1.0;
				}

				for (let i = 0; i < cardCount; i++) {
					const slot = deckSlots[i];
					let delta = (((i - scrollPos) % cardCount) + cardCount) % cardCount;
					if (delta > cardCount * 0.5) delta -= cardCount;
					const absD = Math.abs(delta);

					// 袋口初始位置（用于 0 -> 0.4s 无缝平滑滑入回廊）
					const px = 0;
					const py = pouchLift + i * stepY;
					const pz = 0.02 - i * 0.011 + morphO * 0.34;

					// 连续 3D CoverFlow 拱形轨迹
					const signD = delta >= 0 ? 1 : -1;
					const cAmp = Math.min(absD, 2.5);
					let cx = signD * (absD * 1.52 - cAmp * cAmp * 0.075);
					let cy = -Math.min(0.24, absD * absD * 0.042);
					let cz = 0.52 - Math.min(2.3, absD * absD * 0.48);
					let cry = clamp(-delta * 0.34, -0.68, 0.68);
					let crx = 0;
					let crz = clamp(-delta * 0.032, -0.08, 0.08);
					let cScale = 1.05 - Math.min(0.24, absD * 0.105);
					let cOpacity = smoothstep(2.65, 1.72, absD);
					let cDim = smoothstep(0.18, 1.35, absD) * 0.38;

					const isWinner = i === sim.winnerIndex;
					if (lockP > 0) {
						if (isWinner) {
							// 中签卡稳居中轴微微倾转展示真分层视差与彩虹光泽，随即无缝装入评级壳
							cx = lerp(cx, 0, lockP);
							cy = lerp(cy, 0, lockP);
							cz = lerp(cz, 0.6, lockP);
							cry = Math.sin(lockP * Math.PI) * 0.24;
							crx = -Math.sin(lockP * Math.PI) * 0.075;
							crz = 0;
							cScale = lerp(cScale, 1.08, lockP);
							cOpacity = 1;
							cDim = 0;
						} else {
							cx *= 1 + lockP * 0.52;
							cz -= lockP * 1.35;
							cOpacity *= clamp(1 - lockP * 1.45, 0, 1);
							cDim = Math.min(0.7, cDim + lockP * 0.35);
						}
					}

					const x = lerp(px, cx, blendIn);
					const y = lerp(py, cy, blendIn);
					const z = lerp(pz, cz, blendIn);
					const rx = lerp(cardRx, crx, blendIn);
					const ry = lerp(0, cry, blendIn);
					const rz = lerp(0, crz, blendIn);
					const sc = lerp(1.0, cScale, blendIn);
					const op = lerp(1.0, cOpacity, blendIn);

					if (op > 0.015) {
						drawCmds.push({
							slot,
							cardIdx: i,
							x,
							y,
							z,
							rx,
							ry,
							rz,
							scale: sc,
							opacity: op,
							dim: cDim * blendIn,
							hudAlpha: Math.max(hudAlpha, blendIn),
							angleX: isWinner && lockP > 0 ? cry * 2.1 : clamp(-delta * 0.55, -1, 1),
							angleY: isWinner && lockP > 0 ? -crx * 2.2 : 0.12,
							special: slot.spec.highlight ? 1.0 : 0.0,
							flash: isWinner ? sim.chaseFlash : 0.0,
						});
					}
				}

				if (elapsed >= SWEEP_SEC + LOCK_SEC) {
					notifyCompleteOnce();
				}
			} else {
				// —— Beat 2（银口半探）→ Beat 3 Manual（手握 3D 错落卡堆与弧线绕后翻切） ——
				const dragRatio = clamp(Math.abs(sim.swipeX) / 1.85, 0, 1);
				const deckTiltX = -sim.tiltY * 0.14;
				const deckTiltY = sim.tiltX * 0.18;
				const lastIdx = cardCount - 1;
				const winLockP =
					sim.deckWinnerAt >= 0
						? smoothstep(0, 1, clamp(1 - (sim.deckWinnerAt - sim.time) / 0.44, 0, 1))
						: 0;

				for (let i = 0; i < cardCount; i++) {
					const slot = deckSlots[i];
					const Z = (i - sim.topCardIdx + cardCount) % cardCount;
					const offIdx = Math.min(Z, DECK_OFF_X.length - 1);

					// 1) 袋口整齐叠放位（Beat 2）
					const px = 0;
					const py = pouchLift + i * stepY;
					const pz = 0.02 - i * 0.011;

					// 2) 手握错落卡堆位（Beat 3）
					let mx: number = DECK_OFF_X[offIdx];
					let my: number = 0.01 + DECK_OFF_Y[offIdx];
					let mz = 0.44 - Z * 0.052;
					let mrx = deckTiltX * (Z === 0 ? 1 : 0.55);
					let mry = deckTiltY * (Z === 0 ? 1 : 0.55);
					let mrz: number = DECK_ROT_Z[offIdx];
					let mScale = 1.04 - Z * 0.01;
					let mOpacity = 1.0;

					if (Z === 0 && sim.beat === "deck") {
						const absX = Math.abs(sim.swipeX);
						mx += sim.swipeX;
						my += sim.swipeY - absX * 0.03;
						// 克制微小抬升，彻底消除冲屏 bug
						mz += Math.min(0.08, absX * 0.04);
						mry += sim.swipeX * 0.16;
						mrz += -sim.swipeX * 0.065;
					} else if (Z === 1 && dragRatio > 0.005) {
						mx = lerp(mx, 0, dragRatio * 0.78);
						my = lerp(my, 0.01, dragRatio * 0.78);
						mz += dragRatio * 0.045;
						mrz = lerp(mrz, 0, dragRatio * 0.78);
						mScale = lerp(mScale, 1.04, dragRatio * 0.78);
					}

					// 翻切中飞向卡堆背面的 3D 优雅弧线（平顺侧绕、绝不冲向镜头）
					const fly = sim.flyingCards.find((f) => f.idx === i);
					if (fly && morphO > 0.45) {
						const t = clamp(fly.t, 0, 1);
						const apexX = fly.dir * 2.15;
						const apexY = 0.08;
						const apexZ = 0.5;
						const backZ = -0.28;
						const apexRy = deckTiltY + fly.dir * 0.46;
						const apexRz = -fly.dir * 0.16;

						const targetSlot = Z === 0 ? lastIdx : Z;
						const tIdx = Math.min(targetSlot, DECK_OFF_X.length - 1);
						const endX = DECK_OFF_X[tIdx];
						const endY = 0.01 + DECK_OFF_Y[tIdx];
						const endZ = 0.44 - targetSlot * 0.052;
						const endRz = DECK_ROT_Z[tIdx];
						const endScale = 1.04 - targetSlot * 0.01;

						if (t < 0.4) {
							const k = 1 - (1 - t / 0.4) ** 2.2;
							mx = lerp(fly.startX, apexX, k);
							my = lerp(fly.startY, apexY, k);
							mz = lerp(fly.startZ, apexZ, k);
							mry = lerp(deckTiltY + fly.startRy, apexRy, k);
							mrz = lerp(fly.startRz, apexRz, k);
							mScale = lerp(1.04, 0.99, k);
						} else if (t < 0.62) {
							const k = smoothstep(0.4, 0.62, t);
							mx = lerp(apexX, fly.dir * 1.9, k);
							my = lerp(apexY, 0.02, k);
							mz = lerp(apexZ, backZ, k);
							mry = lerp(apexRy, deckTiltY, k);
							mrz = lerp(apexRz, -fly.dir * 0.11, k);
							mScale = lerp(0.99, 0.96, k);
						} else {
							const k = smoothstep(0.62, 1.0, t);
							mx = lerp(fly.dir * 1.9, endX, k);
							my = lerp(0.02, endY, k);
							mz = lerp(backZ, endZ, k * k);
							mry = deckTiltY;
							mrz = lerp(-fly.dir * 0.11, endRz, k);
							mScale = lerp(0.96, endScale, k);
						}
					}

					// 压轴卡揭晓定格：其余陪跑卡柔和退散，压轴卡端正居中迎向 3D 评级壳
					if (winLockP > 0) {
						if (i === lastIdx) {
							mx = lerp(mx, 0, winLockP);
							my = lerp(my, 0, winLockP);
							mz = lerp(mz, 0.56, winLockP);
							mrx = lerp(mrx, 0, winLockP);
							mry = lerp(mry, 0, winLockP);
							mrz = lerp(mrz, 0, winLockP);
							mScale = lerp(mScale, 1.07, winLockP);
						} else {
							mOpacity *= clamp(1 - winLockP * 1.45, 0, 1);
							mz -= winLockP * 0.5;
						}
					}

					if (mOpacity > 0.015) {
						drawCmds.push({
							slot,
							cardIdx: i,
							x: lerp(px, mx, morphO),
							y: lerp(py, my, morphO),
							z: lerp(pz, mz, morphO),
							rx: lerp(cardRx, mrx, morphO),
							ry: lerp(0, mry, morphO),
							rz: lerp(0, mrz, morphO),
							scale: lerp(0.99, mScale, morphO),
							opacity: mOpacity,
							dim: Z > 0 ? Math.min(0.28, Z * 0.07) * morphO : 0,
							hudAlpha,
							angleX: clamp(sim.tiltX + (Z === 0 ? sim.swipeX * 0.25 : 0), -1, 1),
							angleY: clamp(sim.tiltY, -1, 1),
							special: slot.spec.highlight ? 1.0 : 0.0,
							flash: i === lastIdx ? sim.chaseFlash : 0.0,
						});
					}
				}
			}
		}

		// C) 先绘制仍在袋内的铝箔袋身背壁 + 排序后的 3D 卡片 + 铝箔前壁与撕拉条
		const drawCards = (ctxGl: WebGL2RenderingContext) => {
			if (drawCmds.length === 0) return;
			// 从远到近按 Z 排序，保证透明边与多层叠卡无任何混合伪影
			drawCmds.sort((a, b) => a.z - b.z);

			// biome-ignore lint/correctness/useHookAtTopLevel: WebGL2RenderingContext.useProgram 不是 React Hook
			ctxGl.useProgram(cardProg);
			ctxGl.uniformMatrix4fv(cLoc.proj, false, proj);
			ctxGl.uniformMatrix4fv(cLoc.view, false, view);
			ctxGl.uniform1i(cLoc.art, 0);
			ctxGl.uniform1i(cLoc.zones, 1);
			ctxGl.uniform1i(cLoc.distant, 2);
			ctxGl.uniform1i(cLoc.hud, 3);
			ctxGl.uniform1f(cLoc.time, sim.time);

			for (const cmd of drawCmds) {
				const { slot } = cmd;
				// 若正面为动态视频卡，每帧直传视频帧到 GPU 纹理
				if (slot.videoEl && slot.videoEl.readyState >= 2) {
					try {
						uploadSourceTex(ctxGl, slot.artTex, slot.videoEl, false);
					} catch {
						// 忽略视频首帧未就绪
					}
				}

				const cardM = mat4Mul(
					rootM,
					mat4TRS(cmd.x, cmd.y, cmd.z, cmd.rx, cmd.ry, cmd.rz, cmd.scale),
				);
				ctxGl.uniformMatrix4fv(cLoc.model, false, cardM);
				ctxGl.uniform1f(cLoc.idx, cmd.cardIdx);
				ctxGl.uniform2f(cLoc.angle, cmd.angleX, cmd.angleY);
				ctxGl.uniform1f(cLoc.opacity, cmd.opacity);
				ctxGl.uniform1f(cLoc.hudAlpha, cmd.hudAlpha);
				ctxGl.uniform1f(cLoc.special, cmd.special);
				ctxGl.uniform1f(cLoc.flash, cmd.flash);
				ctxGl.uniform1f(cLoc.dim, cmd.dim);
				ctxGl.uniform1f(
					cLoc.hasLayers,
					slot.zonesReady && slot.distantReady && !slot.videoEl ? 1.0 : 0.0,
				);

				ctxGl.activeTexture(ctxGl.TEXTURE0);
				ctxGl.bindTexture(ctxGl.TEXTURE_2D, slot.artTex);
				ctxGl.activeTexture(ctxGl.TEXTURE1);
				ctxGl.bindTexture(ctxGl.TEXTURE_2D, slot.zonesTex);
				ctxGl.activeTexture(ctxGl.TEXTURE2);
				ctxGl.bindTexture(ctxGl.TEXTURE_2D, slot.distantTex);
				ctxGl.activeTexture(ctxGl.TEXTURE3);
				ctxGl.bindTexture(ctxGl.TEXTURE_2D, slot.hudTex);

				ctxGl.uniform1f(cLoc.isEdge, 1.0);
				ctxGl.bindVertexArray(cardGeo.edgeVao);
				ctxGl.drawElements(ctxGl.TRIANGLES, cardGeo.edgeCount, ctxGl.UNSIGNED_SHORT, 0);

				ctxGl.uniform1f(cLoc.isEdge, 0.0);
				ctxGl.bindVertexArray(cardGeo.faceVao);
				ctxGl.drawElements(ctxGl.TRIANGLES, cardGeo.faceCount, ctxGl.UNSIGNED_SHORT, 0);
			}
		};

		if (sleeveOpacity > 0.01) {
			// 先画卡堆（依赖深度缓冲让铝箔前壁精准遮挡袋内卡片下半身，零穿模）
			drawCards(gl);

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
			gl.uniform3f(fLoc.camPos, 0, 0.06, sim.camZ);
			gl.uniform1f(fLoc.opacity, sleeveOpacity);

			gl.enable(gl.CULL_FACE);
			gl.cullFace(gl.BACK);
			gl.uniform1i(fLoc.mode, 2);
			gl.bindVertexArray(backMesh.vao);
			gl.drawElements(gl.TRIANGLES, backMesh.indices.length, gl.UNSIGNED_SHORT, 0);

			gl.cullFace(gl.FRONT);
			gl.uniform1i(fLoc.mode, 1);
			gl.drawElements(gl.TRIANGLES, backMesh.indices.length, gl.UNSIGNED_SHORT, 0);

			gl.disable(gl.CULL_FACE);
			gl.uniform1i(fLoc.mode, 0);
			gl.bindVertexArray(frontMesh.vao);
			gl.drawElements(gl.TRIANGLES, frontMesh.indices.length, gl.UNSIGNED_SHORT, 0);

			const stripVisible = !sim.stripDetached || Math.abs(stripNodes[0].x) < 6.5;
			if (stripVisible && fadeOut < 0.7) {
				gl.uniform1i(fLoc.mode, 0);
				gl.bindVertexArray(stripMesh.vao);
				gl.drawElements(gl.TRIANGLES, stripMesh.indices.length, gl.UNSIGNED_SHORT, 0);
			}
		} else {
			drawCards(gl);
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
		sim.lastMoveClientX = clientX;
		sim.lastMoveTime = performance.now();
		sim.dragMovedPx = 0;
		sim.dragWorldX = wx;
		sim.dragWorldY = wy;

		// Beat 3 Manual：直接在同一 3D 舞台左右划切卡片
		if (sim.beat === "deck" && sim.deckWinnerAt < 0 && !sim.completeNotified) {
			if (Math.abs(wx) < 1.85 && Math.abs(wy) < 1.95) {
				sim.dragMode = "deck";
				sim.swipeVelX = 0;
				return "deck";
			}
			return null;
		}

		// Beat 2（银口半探出）：向上拉出或轻点抽出
		if (sim.stripDetached && sim.beat === "mouth" && sim.cardExtract < 0.76) {
			if (Math.abs(wx) < 1.45 && wy > TEAR_Y - 1.2 && wy < TEAR_Y + 1.9) {
				sim.autoExtractAt = -1;
				sim.dragMode = "draw";
				return "draw";
			}
			return null;
		}

		// Beat 1（密封态）：撕拉带 / 袋肚按压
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

		if (sim.dragMode === "deck") {
			const now = performance.now();
			const stepDt = Math.max(8, now - sim.lastMoveTime) / 1000;
			const instVel = (clientX - sim.lastMoveClientX) / stepDt;
			sim.swipeVelX = sim.swipeVelX * 0.55 + instVel * 0.45;
			sim.lastMoveClientX = clientX;
			sim.lastMoveTime = now;
			if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
			sim.swipeTargetX = clamp(dx / 118, -2.6, 2.6);
			sim.swipeTargetY = clamp(-dy / 260, -0.55, 0.55);
			return;
		}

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
			const nextExtract = clamp(0.32 + pullUp / 185, 0.26, 1.0);
			if (
				Math.abs(nextExtract - sim.cardExtractTarget) > 0.04 &&
				sim.time - sim.lastSlideSoundAt > 0.22
			) {
				sim.lastSlideSoundAt = sim.time;
				callbacks.onCardSlide?.();
			}
			sim.cardExtractTarget = nextExtract;
			if (nextExtract >= 0.72) {
				startExtractToEnd(false);
			}
		}
	};

	const pointerUp = (cancelled: boolean) => {
		const mode = sim.dragMode;
		sim.dragMode = null;
		sim.pressingBelly = false;
		if (!mode) return;

		const isClick = !cancelled && sim.dragMovedPx < 12;

		if (mode === "deck") {
			if (cancelled) {
				sim.swipeTargetX = 0;
				sim.swipeTargetY = 0;
				return;
			}
			const absPx = Math.abs(sim.swipeTargetX * 118);
			const fastFlick = Math.abs(sim.swipeVelX) > 390 && absPx > 22;
			if (absPx > 66 || fastFlick) {
				const dir =
					(sim.swipeTargetX !== 0 ? sim.swipeTargetX : sim.swipeVelX) >= 0 ? 1 : -1;
				flickTopDeckCard(dir);
			} else if (isClick) {
				flickTopDeckCard(sim.topCardIdx % 2 === 0 ? -1 : 1);
			} else {
				sim.swipeTargetX = 0;
				sim.swipeTargetY = 0;
			}
			return;
		}

		if (mode === "tear") {
			if (isClick && !sim.stripDetached) {
				triggerAutoRip(sim.drawFlow === "auto");
				return;
			}
			if (!sim.yielded) {
				sim.pinchTension = 0;
			} else if (!sim.stripDetached && sim.tearProgress > 0.52 && !cancelled) {
				detachStrip(0.9);
			}
			return;
		}

		if (mode === "belly") {
			if (isClick && !sim.stripDetached) {
				triggerAutoRip(sim.drawFlow === "auto");
			}
			return;
		}

		if (mode === "draw") {
			if (isClick || (!cancelled && sim.cardExtractTarget >= 0.52)) {
				startExtractToEnd(false);
			} else {
				sim.cardExtractTarget = 0.32;
			}
		}
	};

	const triggerAutoRip = (autoFlow: boolean) => {
		if (sim.stripDetached || sim.autoRip) {
			if (sim.beat === "mouth") startExtractToEnd(autoFlow);
			return;
		}
		sim.drawFlow = autoFlow ? "auto" : "manual";
		sim.tearDir = 1;
		sim.autoRip = {
			startedAt: sim.time,
			span: autoFlow ? 0.46 : 0.72,
			autoFlow,
		};
	};

	const triggerExtract = () => {
		if (sim.beat === "mouth") {
			startExtractToEnd(sim.drawFlow === "auto");
		} else if (!sim.stripDetached) {
			triggerAutoRip(sim.drawFlow === "auto");
		}
	};

	const triggerDeckNext = () => {
		if (sim.beat === "deck") {
			flickTopDeckCard(sim.topCardIdx % 2 === 0 ? -1 : 1);
		}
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
		remaining: getRemainingCount(),
	});

	const dispose = () => {
		disposed = true;
		window.cancelAnimationFrame(rafId);
		disposeDeckSlots();
		if (!gl) return;
		gl.deleteTexture(coverTex);
		gl.deleteTexture(outerNormTex);
		gl.deleteTexture(crinkleNormTex);
		gl.deleteProgram(foilProg);
		gl.deleteProgram(cardProg);
		gl.deleteProgram(shadowProg);
		gl = null;
	};

	return {
		setAssets,
		setDeck,
		resize,
		setPointerNDC,
		pointerDown,
		pointerMove,
		pointerUp,
		triggerAutoRip,
		triggerExtract,
		triggerDeckNext,
		getSnapshot,
		dispose,
	};
}
