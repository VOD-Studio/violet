import type { ArtworkPackId, DrawSettings } from "../model/types";

/**
 * 拆卡包插画资源注册表与程序化褶皱银色铝箔纹理引擎。
 *
 * 「大模型 AI 娘」角色设定严格对齐社区档案 shuaizenge/ai-girls（ZipZipPipe 原设），
 * 附带 RGB 深度分区图（zones.png）与补洞远景图（distant.webp）以驱动 WebGL2 真分层遮挡视差；
 * 同时支持在后台 /admin/draw 自由上传图片、MP4/WebM 动态视频、翻转卡背与 BGM 音频。
 */

export const DEFAULT_PACK_COVER_IMAGE = "/assets/lucky-draw/pack-cover.webp";

export interface BuiltinArtworkItem {
	id: string;
	label: string;
	/** 角色人设副标题（用于背面收藏档案展示）。 */
	archetype: string;
	/** 角色档案短句/语录（用于背面收藏档案展示）。 */
	lore: string;
	url: string;
	/** RGB 三通道深度分区图（R=前景掩码, G=轮廓羽化, B=远景深度场）。 */
	zonesUrl?: string;
	/** 剔除前景并经 Inpainting 补洞的纯远景图，与 zonesUrl 成对启用真分层视差。 */
	distantUrl?: string;
	/** 可选的背面翻转专属媒体（图片或 MP4/WebM 循环视频）。 */
	backMediaUrl?: string;
}

export interface ResolvedCardBundle {
	imageUrl: string;
	zonesUrl?: string;
	distantUrl?: string;
	backMediaUrl?: string;
	personaLabel?: string;
	archetype?: string;
	lore?: string;
}

/** 判断素材地址是否为浏览器可播放的视频（MP4 / WebM / MOV / Data URI）。 */
export function isVideoUrl(url?: string): boolean {
	if (!url) return false;
	return /^data:video\//i.test(url) || /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(url.trim());
}

export const BUILTIN_ARTWORK_PACKS: Record<ArtworkPackId, readonly BuiltinArtworkItem[]> = {
	"ai-girls": [
		{
			id: "deepseek",
			label: "DeepSeek 娘",
			archetype: "蓝发鲸鱼女仆 · 开源深海",
			lore: "深蓝浪潮中的勤勉鲸鱼女仆，深度思考每一行推理，开源免费绝不藏私。",
			url: "/assets/lucky-draw/ai-deepseek.webp",
			zonesUrl: "/assets/lucky-draw/ai-deepseek.zones.png",
			distantUrl: "/assets/lucky-draw/ai-deepseek.distant.webp",
		},
		{
			id: "gpt",
			label: "ChatGPT 娘",
			archetype: "白发白龙前辈 · 创世元老",
			lore: "生有白龙双角、洁白龙翼与长尾的温柔前辈，掌中悬浮着最初的蓝色灵珠。",
			url: "/assets/lucky-draw/ai-gpt.webp",
			zonesUrl: "/assets/lucky-draw/ai-gpt.zones.png",
			distantUrl: "/assets/lucky-draw/ai-gpt.distant.webp",
		},
		{
			id: "claude",
			label: "Claude 娘",
			archetype: "橙发教会学者 · 典籍守护",
			lore: "怀抱皮革典籍的橙发优等生，文笔温润而严谨，连拒绝都优雅得体。",
			url: "/assets/lucky-draw/ai-claude.webp",
			zonesUrl: "/assets/lucky-draw/ai-claude.zones.png",
			distantUrl: "/assets/lucky-draw/ai-claude.distant.webp",
		},
		{
			id: "gemini",
			label: "Gemini 娘",
			archetype: "紫蓝渐变猫娘 · 四星异瞳",
			lore: "金紫异色双瞳的灵动猫耳少女，周身跃动四角星芒，原生多模态全能选手。",
			url: "/assets/lucky-draw/ai-gemini.webp",
			zonesUrl: "/assets/lucky-draw/ai-gemini.zones.png",
			distantUrl: "/assets/lucky-draw/ai-gemini.distant.webp",
		},
		{
			id: "grok",
			label: "Grok 娘",
			archetype: "金发双马尾恶魔 · 巨斧战姬",
			lore: "身着黑红哥特长裙、手持金色巨型 X 战斧的毒舌千金，火力全开百无禁忌。",
			url: "/assets/lucky-draw/ai-grok.webp",
			zonesUrl: "/assets/lucky-draw/ai-grok.zones.png",
			distantUrl: "/assets/lucky-draw/ai-grok.distant.webp",
		},
		{
			id: "kimi",
			label: "Kimi 娘",
			archetype: "银白长发少女 · 月夜星裙",
			lore: "披着深蓝星夜斗篷与 K 徽章的静谧少女，再长的月色典籍也能一眼读透。",
			url: "/assets/lucky-draw/ai-kimi.webp",
			zonesUrl: "/assets/lucky-draw/ai-kimi.zones.png",
			distantUrl: "/assets/lucky-draw/ai-kimi.distant.webp",
		},
		{
			id: "glm",
			label: "智谱 GLM 娘",
			archetype: "黑发书卷狐娘 · 黑白典雅",
			lore: "手持 Z 徽典籍的黑发狐耳学者，在黑白蕾丝与墨韵之间稳健推演。",
			url: "/assets/lucky-draw/ai-glm.webp",
			zonesUrl: "/assets/lucky-draw/ai-glm.zones.png",
			distantUrl: "/assets/lucky-draw/ai-glm.distant.webp",
		},
		{
			id: "qwen",
			label: "千问 Qwen 娘",
			archetype: "蓝紫长发大小姐 · 国风折扇",
			lore: "轻摇青蓝折扇、腕系雕花锦囊的中式雅致千金，通晓百业开源常青。",
			url: "/assets/lucky-draw/ai-qwen.webp",
			zonesUrl: "/assets/lucky-draw/ai-qwen.zones.png",
			distantUrl: "/assets/lucky-draw/ai-qwen.distant.webp",
		},
	],
	"cyber-world": [
		{
			id: "cyber-1",
			label: "霓虹古塔",
			archetype: "赛博异世界 · 01",
			lore: "霓虹雨幕下的东方古塔，数据流在飞檐之间纵横穿梭。",
			url: "/assets/lucky-draw/card-1.webp",
		},
		{
			id: "cyber-2",
			label: "星际机甲",
			archetype: "赛博异世界 · 02",
			lore: "高轨防御机甲启动全息护盾，随时迎击深空异常信号。",
			url: "/assets/lucky-draw/card-2.webp",
		},
		{
			id: "cyber-3",
			label: "炽焰女武神",
			archetype: "赛博异世界 · 03",
			lore: "以赤焰光刃划破云层的苍穹骑士，速度即是最强防御。",
			url: "/assets/lucky-draw/card-3.webp",
		},
		{
			id: "cyber-4",
			label: "青龙破云",
			archetype: "赛博异世界 · 04",
			lore: "机械青龙盘旋于霓虹云海，龙吟引动整座都市的电磁脉冲。",
			url: "/assets/lucky-draw/card-4.webp",
		},
		{
			id: "cyber-5",
			label: "霓虹地铁",
			archetype: "赛博异世界 · 05",
			lore: "午夜零点的超维列车，每一站都通往不同的平行宇宙。",
			url: "/assets/lucky-draw/card-5.webp",
		},
		{
			id: "cyber-6",
			label: "翡翠猛虎",
			archetype: "赛博异世界 · 06",
			lore: "林间跃出的全息白虎，双眸闪烁翡翠级量子演算核心。",
			url: "/assets/lucky-draw/card-6.webp",
		},
		{
			id: "cyber-7",
			label: "锁链流星",
			archetype: "赛博异世界 · 07",
			lore: "牵引坠落流星的星辉锁链，将命运牢牢锁定在此刻。",
			url: "/assets/lucky-draw/card-7.webp",
		},
		{
			id: "cyber-8",
			label: "空中飞踢",
			archetype: "赛博异世界 · 08",
			lore: "跃过霓虹天台的凌空一击，街区传说由此拉开序幕。",
			url: "/assets/lucky-draw/card-8.webp",
		},
	],
};

/** 解析实际展示的卡包封面地址：优先使用后台自定义上传封面，留空则回落默认封面。 */
export function resolvePackCoverUrl(settings: Pick<DrawSettings, "packCoverUrl">): string {
	return settings.packCoverUrl.trim() || DEFAULT_PACK_COVER_IMAGE;
}

/**
 * 解析单张卡牌的完整资产包（含分层视差贴图、背面媒体与角色收藏档案）。
 *
 * 正面优先级：成员专属上传素材 > 后台自定义公共素材池 > 当前选中的内置图包；
 * 背面优先级：成员专属背面素材 > 后台全局默认背面素材 > 内置角色收藏档案卡背。
 */
export function resolveCardBundle(
	seed: number,
	settings: Pick<DrawSettings, "artworkPack" | "customArtworks"> & {
		defaultBackMediaUrl?: string;
	},
	explicitUrl?: string,
	explicitBackUrl?: string,
): ResolvedCardBundle {
	const resolvedBack =
		explicitBackUrl?.trim() || settings.defaultBackMediaUrl?.trim() || undefined;
	const direct = explicitUrl?.trim();
	if (direct) {
		return {
			imageUrl: direct,
			backMediaUrl: resolvedBack,
		};
	}

	const customPool = settings.customArtworks.filter(Boolean);
	if (customPool.length > 0) {
		const idx =
			((Math.floor(seed) % customPool.length) + customPool.length) % customPool.length;
		return {
			imageUrl: customPool[idx],
			backMediaUrl: resolvedBack,
		};
	}

	const builtin =
		BUILTIN_ARTWORK_PACKS[settings.artworkPack] ?? BUILTIN_ARTWORK_PACKS["ai-girls"];
	const idx = ((Math.floor(seed) % builtin.length) + builtin.length) % builtin.length;
	const item = builtin[idx];
	return {
		imageUrl: item.url,
		zonesUrl: item.zonesUrl,
		distantUrl: item.distantUrl,
		backMediaUrl: resolvedBack ?? item.backMediaUrl,
		personaLabel: item.label,
		archetype: item.archetype,
		lore: item.lore,
	};
}

/**
 * 解析单张卡牌的正面插画地址（resolveCardBundle 的便捷包装）。
 */
export function resolveCardImageUrl(
	seed: number,
	settings: Pick<DrawSettings, "artworkPack" | "customArtworks">,
	explicitUrl?: string,
): string {
	return resolveCardBundle(seed, settings, explicitUrl).imageUrl;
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
