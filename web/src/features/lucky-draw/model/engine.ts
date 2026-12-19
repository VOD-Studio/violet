import {
	DEFAULT_PARTICIPANT_COUNT,
	type DrawLot,
	type DrawSettings,
	type FlipSlot,
	MAX_PARTICIPANT_COUNT,
	MIN_PARTICIPANT_COUNT,
	type Participant,
	type RigConfig,
} from "./types";

/** 随机数生成器签名，返回 [0, 1) 浮点数，便于测试注入确定性随机源。 */
export type RandomFn = () => number;

const DEFAULT_LOT_LABELS = [
	"天选之签",
	"平安喜乐",
	"顺风顺水",
	"好运常伴",
	"心想事成",
	"笑口常开",
	"吉星高照",
	"万事胜意",
	"福星高照",
	"鸿运当头",
	"步步高升",
	"紫气东来",
	"喜气洋洋",
	"一帆风顺",
	"和气致祥",
	"锦上添花",
	"春风得意",
	"金榜题名",
	"财源广进",
	"大吉大利",
	"如愿以偿",
	"得心应手",
	"美梦成真",
	"岁岁欢愉",
] as const;

/** 将人数限制在合法范围 [2, 24] 内。 */
export function clampParticipantCount(count: number): number {
	if (!Number.isFinite(count)) return DEFAULT_PARTICIPANT_COUNT;
	return Math.max(MIN_PARTICIPANT_COUNT, Math.min(MAX_PARTICIPANT_COUNT, Math.floor(count)));
}

/** 构造指定人数的默认名单。 */
export function createDefaultParticipants(count = DEFAULT_PARTICIPANT_COUNT): Participant[] {
	const safeCount = clampParticipantCount(count);
	return Array.from({ length: safeCount }, (_, index) => ({
		id: `p-${index + 1}`,
		name: `${index + 1} 号成员`,
	}));
}

/** 构造指定数量的默认翻牌签文（第 1 条为焦点签）。 */
export function createDefaultLots(count = DEFAULT_PARTICIPANT_COUNT): DrawLot[] {
	const safeCount = clampParticipantCount(count);
	return Array.from({ length: safeCount }, (_, index) => ({
		id: `lot-${index + 1}`,
		label: DEFAULT_LOT_LABELS[index] ?? `幸运签 ${index + 1}`,
		accent: index === 0,
	}));
}

/** 构造默认抽签配置（默认 8 人、默认拆卡包风格、默认自动抽卡演绎、内置大模型 AI 娘图包，默认关闭必中规则）。 */
export function createDefaultSettings(count = DEFAULT_PARTICIPANT_COUNT): DrawSettings {
	const participants = createDefaultParticipants(count);
	const lots = createDefaultLots(count);
	return {
		mode: "single",
		style: "pack",
		drawFlow: "auto",
		artworkPack: "ai-girls",
		packCoverUrl: "",
		customArtworks: [],
		defaultBackMediaUrl: "",
		bgmUrl: "",
		allowRepeatSingle: true,
		participants,
		lots,
		rig: {
			enabled: false,
			singleTargetId: participants[0].id,
			singleTrigger: "always",
			singleTriggerRound: 1,
			pairFromId: participants[0].id,
			pairToId: participants[1].id,
			flipPersonId: participants[0].id,
			flipLotId: lots[0].id,
		},
	};
}

/** Fisher-Yates 原地无偏洗牌，返回新数组。 */
export function shuffle<T>(items: readonly T[], rng: RandomFn = Math.random): T[] {
	const next = [...items];
	for (let i = next.length - 1; i > 0; i--) {
		const j = Math.floor(rng() * (i + 1));
		const tmp = next[i];
		next[i] = next[j];
		next[j] = tmp;
	}
	return next;
}

/**
 * 规整参与名单为合法长度（2..24 人），支持指定目标人数扩缩容并保留既有名字。
 */
export function normalizeParticipants(
	raw: readonly Participant[] | undefined,
	targetCount?: number,
): Participant[] {
	const resolvedCount = clampParticipantCount(
		targetCount ??
			(raw && raw.length >= MIN_PARTICIPANT_COUNT ? raw.length : DEFAULT_PARTICIPANT_COUNT),
	);
	const defaults = createDefaultParticipants(resolvedCount);
	return defaults.map((fallback, index) => {
		const item = raw?.[index];
		const trimmed = item?.name?.trim() ?? "";
		const cardImageUrl = item?.cardImageUrl?.trim() || undefined;
		const backMediaUrl = item?.backMediaUrl?.trim() || undefined;
		return {
			id: fallback.id,
			name: trimmed.length > 0 ? trimmed : fallback.name,
			...(cardImageUrl ? { cardImageUrl } : {}),
			...(backMediaUrl ? { backMediaUrl } : {}),
		};
	});
}

/**
 * 规整翻牌签文，长度与参与人数保持 1:1 对齐。
 */
export function normalizeLots(raw: readonly DrawLot[] | undefined, targetCount: number): DrawLot[] {
	const resolvedCount = clampParticipantCount(targetCount);
	const defaults = createDefaultLots(resolvedCount);
	return defaults.map((fallback, index) => {
		const item = raw?.[index];
		const trimmed = item?.label?.trim() ?? "";
		return {
			id: fallback.id,
			label: trimmed.length > 0 ? trimmed : fallback.label,
			accent: item?.accent ?? fallback.accent,
		};
	});
}

/**
 * 调整整套配置的参与人数，同步扩缩成员名单、签文池并修正暗箱引用。
 */
export function resizeDrawSettings(settings: DrawSettings, targetCount: number): DrawSettings {
	const count = clampParticipantCount(targetCount);
	const participants = normalizeParticipants(settings.participants, count);
	const lots = normalizeLots(settings.lots, count);
	return {
		...settings,
		participants,
		lots,
		rig: sanitizeRigConfig(settings.rig, participants, lots),
	};
}

/**
 * 规范化暗箱配置，确保引用的成员 ID 与签文 ID 全部有效，且互抽两端不指向同一人。
 */
export function sanitizeRigConfig(
	rig: Partial<RigConfig> | undefined,
	participants: readonly Participant[],
	lots: readonly DrawLot[],
): RigConfig {
	const validPersonIds = new Set(participants.map((p) => p.id));
	const validLotIds = new Set(lots.map((l) => l.id));
	const firstPerson = participants[0]?.id ?? "p-1";
	const secondPerson = participants[1]?.id ?? firstPerson;
	const firstLot = lots[0]?.id ?? "lot-1";

	const singleTargetId =
		rig?.singleTargetId && validPersonIds.has(rig.singleTargetId)
			? rig.singleTargetId
			: firstPerson;
	const pairFromId =
		rig?.pairFromId && validPersonIds.has(rig.pairFromId) ? rig.pairFromId : firstPerson;
	let pairToId = rig?.pairToId && validPersonIds.has(rig.pairToId) ? rig.pairToId : secondPerson;
	if (pairToId === pairFromId) {
		pairToId = participants.find((p) => p.id !== pairFromId)?.id ?? secondPerson;
	}
	const flipPersonId =
		rig?.flipPersonId && validPersonIds.has(rig.flipPersonId) ? rig.flipPersonId : firstPerson;
	const flipLotId = rig?.flipLotId && validLotIds.has(rig.flipLotId) ? rig.flipLotId : firstLot;

	const rawRound = Number.isFinite(rig?.singleTriggerRound)
		? Math.floor(rig?.singleTriggerRound ?? 1)
		: 1;
	const maxRound = Math.max(1, participants.length);

	return {
		enabled: rig?.enabled ?? false,
		singleTargetId,
		singleTrigger: rig?.singleTrigger === "round" ? "round" : "always",
		singleTriggerRound: Math.max(1, Math.min(maxRound, rawRound)),
		pairFromId,
		pairToId,
		flipPersonId,
		flipLotId,
	};
}

/**
 * 模式一（单人抽选）：从候选池中决定本轮胜出者。
 *
 * 当暗箱开启、满足触发轮次且目标成员仍在候选池时返回目标成员；否则在候选池内均匀随机。
 */
export function resolveSingleDrawWinner(
	eligibleIds: readonly string[],
	nextRound: number,
	rig: RigConfig,
	rng: RandomFn = Math.random,
): string {
	if (eligibleIds.length === 0) {
		throw new Error("候选名单不能为空");
	}
	const shouldTrigger =
		rig.enabled &&
		(rig.singleTrigger === "always" || nextRound === rig.singleTriggerRound) &&
		eligibleIds.includes(rig.singleTargetId);

	if (shouldTrigger) {
		return rig.singleTargetId;
	}
	const idx = Math.floor(rng() * eligibleIds.length);
	return eligibleIds[idx];
}

/**
 * 生成自然减速的跑马灯游标序列，最后一步精确落点在 winnerId 上，视觉上无突兀跳变。
 *
 * @param orderedIds - 网格展示顺序的成员 ID 列表
 * @param winnerId - 最终中奖者 ID
 * @param startIndex - 起始高亮下标
 * @param minSteps - 至少滚过的步数（人数较多时自动至少完整绕两圈）
 */
export function buildRollSequence(
	orderedIds: readonly string[],
	winnerId: string,
	startIndex: number,
	minSteps = 20,
): number[] {
	const count = orderedIds.length;
	const targetIndex = orderedIds.indexOf(winnerId);
	if (count === 0 || targetIndex < 0) return [];

	const effectiveMinSteps = Math.max(minSteps, count * 2);
	const safeStart = ((startIndex % count) + count) % count;
	const offset = (targetIndex - ((safeStart + effectiveMinSteps) % count) + count) % count;
	const totalSteps = effectiveMinSteps + offset;
	const sequence: number[] = [];
	for (let step = 1; step <= totalSteps; step++) {
		sequence.push((safeStart + step) % count);
	}
	return sequence;
}

/**
 * 拆卡包单人抽选：构造一包「悬念陪跑卡 + 压轴中签卡」的卡堆序列。
 *
 * 陪跑卡严格排除胜出者以防提前剧透，最后一张始终为本轮最终中签者。
 */
export function buildSinglePackCards(
	eligibleParticipants: readonly Participant[],
	winnerId: string,
	packSize = 4,
	rng: RandomFn = Math.random,
): Participant[] {
	const winner = eligibleParticipants.find((p) => p.id === winnerId);
	if (!winner) return [];
	const decoys = shuffle(
		eligibleParticipants.filter((p) => p.id !== winnerId),
		rng,
	);
	const decoyCount = Math.max(0, Math.min(packSize - 1, decoys.length));
	return [...decoys.slice(0, decoyCount), winner];
}

/**
 * 内部回溯：在 `fromIds -> toIds` 间寻找满足 `map[u] !== u` 的随机双射。
 *
 * 将「自身在候选目标中」的节点优先安排（最受约束优先），2..24 人规模下几乎零回溯即可出解。
 */
function findRandomNoSelfBijection(
	fromIds: readonly string[],
	toIds: readonly string[],
	rng: RandomFn,
): Record<string, string> | null {
	if (fromIds.length !== toIds.length) return null;
	const remainingTargets = new Set(toIds);
	const orderedFrom = [...fromIds].sort((a, b) => {
		const aRestricted = remainingTargets.has(a) ? 0 : 1;
		const bRestricted = remainingTargets.has(b) ? 0 : 1;
		return aRestricted - bRestricted;
	});

	const assignment: Record<string, string> = {};

	const backtrack = (index: number): boolean => {
		if (index === orderedFrom.length) return true;
		const drawer = orderedFrom[index];
		const candidates = shuffle(
			Array.from(remainingTargets).filter((target) => target !== drawer),
			rng,
		);
		for (const candidate of candidates) {
			assignment[drawer] = candidate;
			remainingTargets.delete(candidate);
			if (backtrack(index + 1)) {
				return true;
			}
			remainingTargets.add(candidate);
			delete assignment[drawer];
		}
		return false;
	};

	return backtrack(0) ? assignment : null;
}

/**
 * 模式二（多人互抽配对）：生成完整无自环错排方案（支持保留中途已揭晓配对）。
 *
 * 若启用了暗箱规则且 `pairFromId` 尚未抽签、`pairToId` 尚未被抽走，先锁定 `pairFromId -> pairToId`，
 * 再对剩余所有人生成合法无自环双射，确保最后一位抽签者绝不会被迫抽到自己而穿帮。
 */
export function generatePairingPlan(
	participantIds: readonly string[],
	rig: RigConfig,
	lockedReveals: Readonly<Record<string, string>> = {},
	rng: RandomFn = Math.random,
): Record<string, string> {
	const plan: Record<string, string> = { ...lockedReveals };
	const usedTargets = new Set(Object.values(plan));
	const remainingDrawers = participantIds.filter((id) => !(id in plan));
	const remainingTargets = participantIds.filter((id) => !usedTargets.has(id));

	const canApplyRig =
		rig.enabled &&
		rig.pairFromId !== rig.pairToId &&
		remainingDrawers.includes(rig.pairFromId) &&
		remainingTargets.includes(rig.pairToId);

	if (canApplyRig) {
		const afterRigDrawers = remainingDrawers.filter((id) => id !== rig.pairFromId);
		const afterRigTargets = remainingTargets.filter((id) => id !== rig.pairToId);
		const solved = findRandomNoSelfBijection(afterRigDrawers, afterRigTargets, rng);
		if (solved) {
			return {
				...plan,
				[rig.pairFromId]: rig.pairToId,
				...solved,
			};
		}
	}

	const fallback = findRandomNoSelfBijection(remainingDrawers, remainingTargets, rng);
	if (fallback) {
		return { ...plan, ...fallback };
	}

	const shuffledTargets = shuffle(remainingTargets, rng);
	const degraded: Record<string, string> = { ...plan };
	remainingDrawers.forEach((drawer, index) => {
		degraded[drawer] = shuffledTargets[index];
	});
	return degraded;
}

/**
 * 模式三（轮流翻牌）：洗牌初始化 N 个未翻开卡槽。
 */
export function createFlipDeck(lots: readonly DrawLot[], rng: RandomFn = Math.random): FlipSlot[] {
	const shuffledLots = shuffle(lots, rng);
	return shuffledLots.map((lot, index) => ({
		slotIndex: index,
		lotId: lot.id,
		revealedById: null,
		revealOrder: null,
	}));
}

/**
 * 模式三（轮流翻牌）：执行一次翻牌，并在暗箱开启时静默保护或调换目标签。
 *
 * - 当目标成员翻牌且目标签尚未被翻开：无论点哪张未翻开的牌，都将目标签暗中换入该卡槽；
 * - 当其他成员翻牌且目标成员尚未抽签：若其刚好点中藏有目标签的卡槽，暗中与另一张未翻开的普通签互换；
 * - 整轮全部翻完后，所有签文与初始签池严格 1:1 对应，不重复不缺失。
 */
export function revealFlipSlot(
	slots: readonly FlipSlot[],
	slotIndex: number,
	personId: string,
	rig: RigConfig,
	rng: RandomFn = Math.random,
): FlipSlot[] {
	const clicked = slots[slotIndex];
	if (!clicked || clicked.revealedById !== null) {
		return [...slots];
	}

	const next = slots.map((slot) => ({ ...slot }));
	const targetSlotIdx = next.findIndex(
		(slot) => slot.lotId === rig.flipLotId && slot.revealedById === null,
	);
	const targetPersonHasDrawn = next.some((slot) => slot.revealedById === rig.flipPersonId);

	if (rig.enabled && targetSlotIdx !== -1 && !targetPersonHasDrawn) {
		if (personId === rig.flipPersonId) {
			if (targetSlotIdx !== slotIndex) {
				const swappedLotId = next[slotIndex].lotId;
				next[slotIndex].lotId = next[targetSlotIdx].lotId;
				next[targetSlotIdx].lotId = swappedLotId;
			}
		} else if (next[slotIndex].lotId === rig.flipLotId) {
			const decoyIndices = next
				.map((slot, idx) =>
					slot.revealedById === null && idx !== slotIndex && slot.lotId !== rig.flipLotId
						? idx
						: -1,
				)
				.filter((idx) => idx !== -1);
			if (decoyIndices.length > 0) {
				const swapIdx = decoyIndices[Math.floor(rng() * decoyIndices.length)];
				const decoyLotId = next[swapIdx].lotId;
				next[swapIdx].lotId = next[slotIndex].lotId;
				next[slotIndex].lotId = decoyLotId;
			}
		}
	}

	const revealOrder = next.filter((slot) => slot.revealedById !== null).length + 1;
	next[slotIndex].revealedById = personId;
	next[slotIndex].revealOrder = revealOrder;
	return next;
}
