import type { ArtworkPackId, DrawSettings } from "../model/types";

/**
 * 拆卡包插画资源注册表与程序化褶皱银色铝箔纹理引擎。
 *
 * 默认内置两套 8 张高清潮流插画（「大模型 AI 娘」与「赛博异世界」），
 * 同时支持在后台 /admin/draw 自由上传自定义卡包封面、公共卡面图池与成员专属卡面。
 */

export const DEFAULT_PACK_COVER_IMAGE = "/assets/lucky-draw/pack-cover.webp";

export interface BuiltinArtworkItem {
	label: string;
	url: string;
}

export const BUILTIN_ARTWORK_PACKS: Record<ArtworkPackId, readonly BuiltinArtworkItem[]> = {
	"ai-girls": [
		{ label: "Gemini 娘", url: "/assets/lucky-draw/ai-gemini.webp" },
		{ label: "Claude 娘", url: "/assets/lucky-draw/ai-claude.webp" },
		{ label: "GPT 娘", url: "/assets/lucky-draw/ai-gpt.webp" },
		{ label: "DeepSeek 娘", url: "/assets/lucky-draw/ai-deepseek.webp" },
		{ label: "Qwen 娘", url: "/assets/lucky-draw/ai-qwen.webp" },
		{ label: "Kimi 娘", url: "/assets/lucky-draw/ai-kimi.webp" },
		{ label: "Grok 娘", url: "/assets/lucky-draw/ai-grok.webp" },
		{ label: "Llama 娘", url: "/assets/lucky-draw/ai-llama.webp" },
	],
	"cyber-world": [
		{ label: "霓虹古塔", url: "/assets/lucky-draw/card-1.webp" },
		{ label: "星际机甲", url: "/assets/lucky-draw/card-2.webp" },
		{ label: "炽焰女武神", url: "/assets/lucky-draw/card-3.webp" },
		{ label: "青龙破云", url: "/assets/lucky-draw/card-4.webp" },
		{ label: "霓虹地铁", url: "/assets/lucky-draw/card-5.webp" },
		{ label: "翡翠猛虎", url: "/assets/lucky-draw/card-6.webp" },
		{ label: "锁链流星", url: "/assets/lucky-draw/card-7.webp" },
		{ label: "空中飞踢", url: "/assets/lucky-draw/card-8.webp" },
	],
};

/** 解析实际展示的卡包封面地址：优先使用后台自定义上传封面，留空则回落默认封面。 */
export function resolvePackCoverUrl(settings: Pick<DrawSettings, "packCoverUrl">): string {
	return settings.packCoverUrl.trim() || DEFAULT_PACK_COVER_IMAGE;
}

/**
 * 解析单张卡牌的插画地址。
 *
 * 优先级：成员专属上传卡面 > 后台自定义公共卡面池 > 当前选中的内置插画图包。
 */
export function resolveCardImageUrl(
	seed: number,
	settings: Pick<DrawSettings, "artworkPack" | "customArtworks">,
	explicitUrl?: string,
): string {
	const direct = explicitUrl?.trim();
	if (direct) return direct;

	const customPool = settings.customArtworks.filter(Boolean);
	if (customPool.length > 0) {
		const idx =
			((Math.floor(seed) % customPool.length) + customPool.length) % customPool.length;
		return customPool[idx];
	}

	const builtin =
		BUILTIN_ARTWORK_PACKS[settings.artworkPack] ?? BUILTIN_ARTWORK_PACKS["ai-girls"];
	const idx = ((Math.floor(seed) % builtin.length) + builtin.length) % builtin.length;
	return builtin[idx].url;
}

let foilTextureCache: string | null = null;

function seededRandom(seed: number) {
	let s = (seed * 9301 + 49297) % 233280;
	return () => {
		s = (s * 9301 + 49297) % 233280;
		return s / 233280;
	};
}

/**
 * 生成逼真的褶皱银色金属铝箔内衬纹理（Data URL，内存缓存）。
 * 用于物理撕拉条翻折背面与撕开后的袋口银色铝箔内壁。
 */
export function getCrumpledFoilDataUrl(): string {
	if (foilTextureCache) return foilTextureCache;
	if (typeof document === "undefined") return "";

	const canvas = document.createElement("canvas");
	canvas.width = 360;
	canvas.height = 108;
	const ctx = canvas.getContext("2d");
	if (!ctx) return "";

	const base = ctx.createLinearGradient(0, 0, 360, 108);
	base.addColorStop(0, "#9aa3ae");
	base.addColorStop(0.22, "#f1f5f9");
	base.addColorStop(0.46, "#7b8490");
	base.addColorStop(0.74, "#f8fafc");
	base.addColorStop(1, "#8e97a3");
	ctx.fillStyle = base;
	ctx.fillRect(0, 0, 360, 108);

	const rng = seededRandom(771);
	const cols = 22;
	const rows = 6;
	const pts: { x: number; y: number }[][] = [];
	for (let r = 0; r <= rows; r++) {
		const row: { x: number; y: number }[] = [];
		for (let c = 0; c <= cols; c++) {
			const jx = c === 0 || c === cols ? 0 : (rng() - 0.5) * 14;
			const jy = r === 0 || r === rows ? 0 : (rng() - 0.5) * 14;
			row.push({ x: (c / cols) * 360 + jx, y: (r / rows) * 108 + jy });
		}
		pts.push(row);
	}

	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			const p00 = pts[r][c];
			const p10 = pts[r][c + 1];
			const p01 = pts[r + 1][c];
			const p11 = pts[r + 1][c + 1];
			for (const tri of [
				[p00, p10, p11],
				[p00, p11, p01],
			]) {
				const lum = Math.floor(105 + rng() * 150);
				ctx.beginPath();
				ctx.moveTo(tri[0].x, tri[0].y);
				ctx.lineTo(tri[1].x, tri[1].y);
				ctx.lineTo(tri[2].x, tri[2].y);
				ctx.closePath();
				ctx.fillStyle = `rgb(${lum}, ${Math.min(255, lum + 3)}, ${Math.min(255, lum + 9)})`;
				ctx.fill();
				ctx.strokeStyle = `rgba(255, 255, 255, ${(0.12 + rng() * 0.34).toFixed(2)})`;
				ctx.lineWidth = 0.7;
				ctx.stroke();
			}
		}
	}

	for (let i = 0; i < 20; i++) {
		const x = rng() * 360;
		const g = ctx.createLinearGradient(x, 0, x + 18, 108);
		g.addColorStop(0, "rgba(255,255,255,0)");
		g.addColorStop(0.5, `rgba(255,255,255,${(0.2 + rng() * 0.3).toFixed(2)})`);
		g.addColorStop(1, "rgba(255,255,255,0)");
		ctx.fillStyle = g;
		ctx.fillRect(x, 0, 18, 108);
	}

	foilTextureCache = canvas.toDataURL("image/png");
	return foilTextureCache;
}
