import {
	createDefaultSettings,
	normalizeLots,
	normalizeParticipants,
	sanitizeRigConfig,
} from "./engine";
import type { DrawMode, DrawSettings, Participant, RigConfig } from "./types";

const STORAGE_KEY = "violet.lucky-draw.settings.v1";

const VALID_MODES = new Set<DrawMode>(["single", "pairing", "flip"]);

/** 从 localStorage 读取并规整抽签配置。 */
export function loadDrawSettings(): DrawSettings {
	const fallback = createDefaultSettings();
	if (typeof window === "undefined") return fallback;
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) return fallback;
		const parsed = JSON.parse(raw) as Partial<DrawSettings>;
		const participants = normalizeParticipants(parsed.participants);
		const lots = normalizeLots(parsed.lots);
		const mode = parsed.mode && VALID_MODES.has(parsed.mode) ? parsed.mode : fallback.mode;
		return {
			mode,
			allowRepeatSingle: parsed.allowRepeatSingle ?? fallback.allowRepeatSingle,
			participants,
			lots,
			rig: sanitizeRigConfig(parsed.rig, participants, lots),
		};
	} catch {
		return fallback;
	}
}

/** 将抽签配置持久化到 localStorage。 */
export function saveDrawSettings(settings: DrawSettings): void {
	if (typeof window === "undefined") return;
	try {
		window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
	} catch {
		// 隐私模式下写入可能抛错，忽略即可
	}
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
 * 解析 URL 查询参数并叠加到基础配置中，便于提前通过短链悄悄预设名单与必中规则。
 *
 * 支持参数：`mode`、`names`（逗号分隔）、`target`、`from`、`to`、`person`、`lot`（1..8）、`rig`（0/1）。
 * 返回 `applied: true` 时调用方应立即使用 `history.replaceState` 擦除地址栏参数避免暴露。
 */
export function applyUrlPreset(
	base: DrawSettings,
	search: string,
): { settings: DrawSettings; applied: boolean } {
	const params = new URLSearchParams(search);
	const relevantKeys = ["mode", "names", "lots", "target", "from", "to", "person", "lot", "rig"];
	const hasAny = relevantKeys.some((key) => params.has(key));
	if (!hasAny) {
		return { settings: base, applied: false };
	}

	let participants = base.participants;
	const namesParam = params.get("names");
	if (namesParam) {
		const split = namesParam
			.split(/[,，\n]/)
			.map((item) => item.trim())
			.filter(Boolean);
		if (split.length > 0) {
			participants = normalizeParticipants(
				participants.map((p, index) => ({
					id: p.id,
					name: split[index] ?? p.name,
				})),
			);
		}
	}

	let lots = base.lots;
	const lotsParam = params.get("lots");
	if (lotsParam) {
		const split = lotsParam
			.split(/[,，\n]/)
			.map((item) => item.trim())
			.filter(Boolean);
		if (split.length > 0) {
			lots = normalizeLots(
				lots.map((l, index) => ({
					...l,
					label: split[index] ?? l.label,
				})),
			);
		}
	}

	const rawMode = params.get("mode") as DrawMode | null;
	let mode: DrawMode = rawMode && VALID_MODES.has(rawMode) ? rawMode : base.mode;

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
			participants,
			lots,
			rig: sanitizeRigConfig(nextRig, participants, lots),
		},
	};
}

/** 生成用于悄悄提前配置的预设链接（包含当前名单、模式与暗箱规则）。 */
export function buildPresetShareUrl(origin: string, settings: DrawSettings): string {
	const url = new URL("/draw", origin);
	url.searchParams.set("mode", settings.mode);
	url.searchParams.set("names", settings.participants.map((p) => p.name).join(","));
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
