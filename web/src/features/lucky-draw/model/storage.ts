import {
	clampParticipantCount,
	createDefaultSettings,
	normalizeLots,
	normalizeParticipants,
	sanitizeRigConfig,
} from "./engine";
import {
	type ArtworkPackId,
	type DrawFlow,
	type DrawMode,
	type DrawSettings,
	type DrawStyle,
	MIN_PARTICIPANT_COUNT,
	type Participant,
	type RigConfig,
} from "./types";

const STORAGE_KEY = "violet.lucky-draw.settings.v1";
const SYNC_CHANNEL_NAME = "violet.lucky-draw.sync";
const VALID_MODES = new Set<DrawMode>(["single", "pairing", "flip"]);
const VALID_STYLES = new Set<DrawStyle>(["minimal", "pack"]);
const VALID_FLOWS = new Set<DrawFlow>(["auto", "manual"]);
const VALID_ARTWORK_PACKS = new Set<ArtworkPackId>(["ai-girls", "cyber-world"]);
const SHORT_CODE_PATTERN = /^[a-zA-Z0-9]{4,16}$/;

/** 将任意不完整/外部加载的抽签配置快照规整为合法的 DrawSettings。 */
export function normalizeDrawSettings(
	parsed: Partial<DrawSettings> | null | undefined,
	fallback: DrawSettings = createDefaultSettings(),
): DrawSettings {
	if (!parsed || typeof parsed !== "object") {
		return fallback;
	}
	const participants = normalizeParticipants(parsed.participants);
	const lots = normalizeLots(parsed.lots, participants.length);
	const mode = parsed.mode && VALID_MODES.has(parsed.mode) ? parsed.mode : fallback.mode;
	const style = parsed.style && VALID_STYLES.has(parsed.style) ? parsed.style : fallback.style;
	const drawFlow =
		parsed.drawFlow && VALID_FLOWS.has(parsed.drawFlow) ? parsed.drawFlow : fallback.drawFlow;
	const artworkPack =
		parsed.artworkPack && VALID_ARTWORK_PACKS.has(parsed.artworkPack)
			? parsed.artworkPack
			: fallback.artworkPack;
	const packCoverUrl = typeof parsed.packCoverUrl === "string" ? parsed.packCoverUrl.trim() : "";
	const customArtworks = Array.isArray(parsed.customArtworks)
		? parsed.customArtworks
				.filter((item): item is string => typeof item === "string")
				.map((item) => item.trim())
				.filter(Boolean)
		: [];
	const defaultBackMediaUrl =
		typeof parsed.defaultBackMediaUrl === "string" ? parsed.defaultBackMediaUrl.trim() : "";
	const bgmUrl = typeof parsed.bgmUrl === "string" ? parsed.bgmUrl.trim() : "";
	return {
		mode,
		style,
		drawFlow,
		artworkPack,
		packCoverUrl,
		customArtworks,
		defaultBackMediaUrl,
		bgmUrl,
		allowRepeatSingle: parsed.allowRepeatSingle ?? fallback.allowRepeatSingle,
		participants,
		lots,
		rig: sanitizeRigConfig(parsed.rig, participants, lots),
	};
}

/** 从 localStorage 读取并规整抽签配置。 */
export function loadDrawSettings(): DrawSettings {
	const fallback = createDefaultSettings();
	if (typeof window === "undefined") return fallback;
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) return fallback;
		const parsed = JSON.parse(raw) as Partial<DrawSettings>;
		return normalizeDrawSettings(parsed, fallback);
	} catch {
		return fallback;
	}
}

/** 将抽签配置持久化到 localStorage 并向同源其他标签页广播同步信号。 */
export function saveDrawSettings(settings: DrawSettings): void {
	if (typeof window === "undefined") return;
	try {
		window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
		if (typeof BroadcastChannel !== "undefined") {
			const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
			channel.postMessage({ type: "settings-updated" });
			channel.close();
		}
	} catch {
		// 隐私模式下写入或广播可能受限，静默降级
	}
}

/**
 * 订阅来自后台管理页（/admin/draw）或其他标签页的配置更新，实现无刷新实时同步。
 */
export function subscribeDrawSettings(onChange: (next: DrawSettings) => void): () => void {
	if (typeof window === "undefined") return () => {};

	const handleStorage = (event: StorageEvent) => {
		if (event.key === STORAGE_KEY) {
			onChange(loadDrawSettings());
		}
	};
	window.addEventListener("storage", handleStorage);

	let channel: BroadcastChannel | null = null;
	if (typeof BroadcastChannel !== "undefined") {
		try {
			channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
			channel.onmessage = () => {
				onChange(loadDrawSettings());
			};
		} catch {
			channel = null;
		}
	}

	return () => {
		window.removeEventListener("storage", handleStorage);
		channel?.close();
	};
}

/** 从当前路由路径或查询参数提取服务端短链码（支持 `/draw/{code}` 与 `/draw?s={code}`）。 */
export function resolveShortCodeFromLocation(
	pathname: string,
	search: string,
	routeCode?: string,
): string | null {
	const fromProp = routeCode?.trim();
	if (fromProp && SHORT_CODE_PATTERN.test(fromProp)) {
		return fromProp.toLowerCase();
	}
	const pathMatch = pathname.match(/^\/draw\/([a-zA-Z0-9]{4,16})\/?$/);
	if (pathMatch?.[1]) {
		return pathMatch[1].toLowerCase();
	}
	const params = new URLSearchParams(search);
	const fromQuery = params.get("s")?.trim();
	if (fromQuery && SHORT_CODE_PATTERN.test(fromQuery)) {
		return fromQuery.toLowerCase();
	}
	return null;
}

/** 按姓名、ID 或 1-based 序号解析参与成员 ID。 */
function matchParticipantId(
	token: string | null,
	participants: readonly Participant[],
): string | null {
	if (!token) return null;
	const trimmed = token.trim();
	if (!trimmed) return null;
	const byId = participants.find((p) => p.id === trimmed);
	if (byId) return byId.id;
	const byName = participants.find((p) => p.name === trimmed);
	if (byName) return byName.id;
	const asIndex = Number(trimmed);
	if (Number.isInteger(asIndex) && asIndex >= 1 && asIndex <= participants.length) {
		return participants[asIndex - 1].id;
	}
	return null;
}

/** UTF-8 安全 Base64URL 编码，用于离线降级时隐藏明文规则参数。 */
function encodeOpaquePayload(settings: DrawSettings): string {
	const bytes = new TextEncoder().encode(JSON.stringify(settings));
	let binary = "";
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/** 解码离线降级短码（`?d=<base64url>`），非法输入返回 null。 */
function decodeOpaquePayload(token: string): Partial<DrawSettings> | null {
	try {
		const padded = token.replace(/-/g, "+").replace(/_/g, "/");
		const mod = padded.length % 4;
		const normalized = mod === 0 ? padded : `${padded}${"=".repeat(4 - mod)}`;
		const binary = atob(normalized);
		const bytes = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i++) {
			bytes[i] = binary.charCodeAt(i);
		}
		const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
			return null;
		}
		return parsed as Partial<DrawSettings>;
	} catch {
		return null;
	}
}

/**
 * 解析 URL 查询参数并叠加到基础配置中，兼容离线不透明令牌 `?d=` 与传统明文查询参数。
 *
 * 返回 `applied: true` 时调用方应立即使用 `history.replaceState` 擦除地址栏参数避免暴露。
 */
export function applyUrlPreset(
	base: DrawSettings,
	search: string,
): { settings: DrawSettings; applied: boolean } {
	const params = new URLSearchParams(search);
	const opaqueToken = params.get("d")?.trim();
	if (opaqueToken) {
		const decoded = decodeOpaquePayload(opaqueToken);
		if (decoded) {
			return {
				applied: true,
				settings: normalizeDrawSettings(decoded, base),
			};
		}
	}

	const relevantKeys = [
		"mode",
		"style",
		"flow",
		"pack",
		"cover",
		"count",
		"names",
		"lots",
		"target",
		"trigger",
		"round",
		"repeat",
		"from",
		"to",
		"person",
		"lot",
		"rig",
	];
	const hasAny = relevantKeys.some((key) => params.has(key));
	if (!hasAny) {
		return { settings: base, applied: false };
	}

	const namesParam = params.get("names");
	const splitNames = namesParam
		? namesParam
				.split(/[,，\n]/)
				.map((item) => item.trim())
				.filter(Boolean)
		: [];

	const countParam = params.get("count");
	const parsedCount = countParam ? Number(countParam) : Number.NaN;
	const targetCount = Number.isFinite(parsedCount)
		? clampParticipantCount(parsedCount)
		: splitNames.length >= MIN_PARTICIPANT_COUNT
			? clampParticipantCount(splitNames.length)
			: base.participants.length;

	const baseResized = normalizeParticipants(base.participants, targetCount);
	const participants =
		splitNames.length > 0
			? normalizeParticipants(
					baseResized.map((p, index) => ({
						id: p.id,
						name: splitNames[index] ?? p.name,
					})),
					targetCount,
				)
			: baseResized;

	const lotsParam = params.get("lots");
	const splitLots = lotsParam
		? lotsParam
				.split(/[,，\n]/)
				.map((item) => item.trim())
				.filter(Boolean)
		: [];
	const baseLots = normalizeLots(base.lots, targetCount);
	const lots =
		splitLots.length > 0
			? normalizeLots(
					baseLots.map((l, index) => ({
						...l,
						label: splitLots[index] ?? l.label,
					})),
					targetCount,
				)
			: baseLots;

	const rawMode = params.get("mode") as DrawMode | null;
	let mode: DrawMode = rawMode && VALID_MODES.has(rawMode) ? rawMode : base.mode;
	const rawStyle = params.get("style") as DrawStyle | null;
	const style: DrawStyle = rawStyle && VALID_STYLES.has(rawStyle) ? rawStyle : base.style;
	const rawFlow = params.get("flow") as DrawFlow | null;
	const drawFlow: DrawFlow = rawFlow && VALID_FLOWS.has(rawFlow) ? rawFlow : base.drawFlow;
	const rawPack = params.get("pack") as ArtworkPackId | null;
	const artworkPack: ArtworkPackId =
		rawPack && VALID_ARTWORK_PACKS.has(rawPack) ? rawPack : base.artworkPack;
	const coverParam = params.get("cover");
	const packCoverUrl = coverParam !== null ? coverParam.trim() : base.packCoverUrl;
	const repeatParam = params.get("repeat");
	const allowRepeatSingle =
		repeatParam === "0" || repeatParam === "false"
			? false
			: repeatParam === "1" || repeatParam === "true"
				? true
				: base.allowRepeatSingle;

	const nextRig: Partial<RigConfig> = { ...base.rig };
	let impliedRigEnable = false;

	const targetId = matchParticipantId(params.get("target"), participants);
	if (targetId) {
		nextRig.singleTargetId = targetId;
		impliedRigEnable = true;
		if (!rawMode) mode = "single";
	}

	const triggerParam = params.get("trigger");
	if (triggerParam === "round" || triggerParam === "always") {
		nextRig.singleTrigger = triggerParam;
	}
	const roundParam = params.get("round");
	if (roundParam) {
		const parsedRound = Number(roundParam);
		if (Number.isInteger(parsedRound) && parsedRound >= 1) {
			nextRig.singleTriggerRound = parsedRound;
			if (!triggerParam) {
				nextRig.singleTrigger = "round";
			}
		}
	}

	const fromId = matchParticipantId(params.get("from"), participants);
	const toId = matchParticipantId(params.get("to"), participants);
	if (fromId && toId && fromId !== toId) {
		nextRig.pairFromId = fromId;
		nextRig.pairToId = toId;
		impliedRigEnable = true;
		if (!rawMode) mode = "pairing";
	}

	const flipPersonId = matchParticipantId(params.get("person"), participants);
	const lotParam = params.get("lot");
	if (flipPersonId) {
		nextRig.flipPersonId = flipPersonId;
		impliedRigEnable = true;
		if (!rawMode) mode = "flip";
	}
	if (lotParam) {
		const lotNum = Number(lotParam);
		const matchedLot =
			lots.find((l) => l.id === lotParam || l.label === lotParam) ??
			(Number.isInteger(lotNum) && lotNum >= 1 && lotNum <= lots.length
				? lots[lotNum - 1]
				: undefined);
		if (matchedLot) {
			nextRig.flipLotId = matchedLot.id;
			impliedRigEnable = true;
			if (!rawMode) mode = "flip";
		}
	}

	const rigParam = params.get("rig");
	if (rigParam === "0" || rigParam === "false") {
		nextRig.enabled = false;
	} else if (rigParam === "1" || rigParam === "true" || impliedRigEnable) {
		nextRig.enabled = true;
	}

	return {
		applied: true,
		settings: {
			...base,
			mode,
			style,
			drawFlow,
			artworkPack,
			packCoverUrl,
			allowRepeatSingle,
			participants,
			lots,
			rig: sanitizeRigConfig(nextRig, participants, lots),
		},
	};
}

/**
 * 离线兜底分享链接：使用不透明 Base64URL 载荷 `?d=...` 完整保留触发轮次与全部素材配置，
 * 避免在地址中暴露任何明文规则字段（在线环境优先使用服务端短链 `/draw/{code}`）。
 */
export function buildPresetShareUrl(origin: string, settings: DrawSettings): string {
	const url = new URL("/draw", origin);
	url.searchParams.set("d", encodeOpaquePayload(settings));
	return url.toString();
}

/** 兼容移动端/微信 WebView 的剪贴板复制辅助。 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
	if (typeof window === "undefined") return false;
	if (navigator.clipboard?.writeText) {
		try {
			await navigator.clipboard.writeText(text);
			return true;
		} catch {
			// 异步请求后部分移动端浏览器可能拦截 Clipboard API，回退到 textarea 选中复制
		}
	}
	try {
		const textarea = document.createElement("textarea");
		textarea.value = text;
		textarea.setAttribute("readonly", "");
		textarea.style.position = "fixed";
		textarea.style.opacity = "0";
		textarea.style.pointerEvents = "none";
		document.body.appendChild(textarea);
		textarea.focus();
		textarea.select();
		const copied = document.execCommand("copy");
		document.body.removeChild(textarea);
		return copied;
	} catch {
		return false;
	}
}
