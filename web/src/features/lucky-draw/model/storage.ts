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

/** 从 localStorage 读取并规整抽签配置。 */
export function loadDrawSettings(): DrawSettings {
	const fallback = createDefaultSettings();
	if (typeof window === "undefined") return fallback;
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) return fallback;
		const parsed = JSON.parse(raw) as Partial<DrawSettings>;
		const participants = normalizeParticipants(parsed.participants);
		const lots = normalizeLots(parsed.lots, participants.length);
		const mode = parsed.mode && VALID_MODES.has(parsed.mode) ? parsed.mode : fallback.mode;
		const style =
			parsed.style && VALID_STYLES.has(parsed.style) ? parsed.style : fallback.style;
		const drawFlow =
			parsed.drawFlow && VALID_FLOWS.has(parsed.drawFlow)
				? parsed.drawFlow
				: fallback.drawFlow;
		const artworkPack =
			parsed.artworkPack && VALID_ARTWORK_PACKS.has(parsed.artworkPack)
				? parsed.artworkPack
				: fallback.artworkPack;
		const packCoverUrl =
			typeof parsed.packCoverUrl === "string" ? parsed.packCoverUrl.trim() : "";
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

/**
 * 解析 URL 查询参数并叠加到基础配置中，便于跨设备悄悄预设人数、名单与必中规则。
 *
 * 支持参数：`mode`、`count`、`names`、`lots`、`target`、`from`、`to`、`person`、`lot`、`rig`（0/1）。
 * 返回 `applied: true` 时调用方应立即使用 `history.replaceState` 擦除地址栏参数避免暴露。
 */
export function applyUrlPreset(
	base: DrawSettings,
	search: string,
): { settings: DrawSettings; applied: boolean } {
	const params = new URLSearchParams(search);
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

	const nextRig: Partial<RigConfig> = { ...base.rig };
	let impliedRigEnable = false;

	const targetId = matchParticipantId(params.get("target"), participants);
	if (targetId) {
		nextRig.singleTargetId = targetId;
		impliedRigEnable = true;
		if (!rawMode) mode = "single";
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
			participants,
			lots,
			rig: sanitizeRigConfig(nextRig, participants, lots),
		},
	};
}

/** 生成用于跨设备悄悄提前配置的预设链接（包含当前人数、名单、签文、模式与暗箱规则）。 */
export function buildPresetShareUrl(origin: string, settings: DrawSettings): string {
	const url = new URL("/draw", origin);
	url.searchParams.set("mode", settings.mode);
	url.searchParams.set("style", settings.style);
	url.searchParams.set("flow", settings.drawFlow);
	url.searchParams.set("pack", settings.artworkPack);
	if (settings.packCoverUrl) {
		url.searchParams.set("cover", settings.packCoverUrl);
	}
	url.searchParams.set("count", String(settings.participants.length));
	url.searchParams.set("names", settings.participants.map((p) => p.name).join(","));
	if (settings.mode === "flip") {
		url.searchParams.set("lots", settings.lots.map((l) => l.label).join(","));
	}
	if (!settings.rig.enabled) {
		url.searchParams.set("rig", "0");
		return url.toString();
	}
	url.searchParams.set("rig", "1");
	if (settings.mode === "single") {
		const idx = settings.participants.findIndex((p) => p.id === settings.rig.singleTargetId);
		if (idx >= 0) url.searchParams.set("target", String(idx + 1));
	} else if (settings.mode === "pairing") {
		const fromIdx = settings.participants.findIndex((p) => p.id === settings.rig.pairFromId);
		const toIdx = settings.participants.findIndex((p) => p.id === settings.rig.pairToId);
		if (fromIdx >= 0 && toIdx >= 0) {
			url.searchParams.set("from", String(fromIdx + 1));
			url.searchParams.set("to", String(toIdx + 1));
		}
	} else if (settings.mode === "flip") {
		const personIdx = settings.participants.findIndex(
			(p) => p.id === settings.rig.flipPersonId,
		);
		const lotIdx = settings.lots.findIndex((l) => l.id === settings.rig.flipLotId);
		if (personIdx >= 0) url.searchParams.set("person", String(personIdx + 1));
		if (lotIdx >= 0) url.searchParams.set("lot", String(lotIdx + 1));
	}
	return url.toString();
}
