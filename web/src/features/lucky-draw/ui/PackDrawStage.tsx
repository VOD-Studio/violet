import {
	Button,
	iconProps,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Tag,
} from "@violet/ui";
import { cn } from "cn";
import {
	ArrowRight,
	Check,
	ChevronDown,
	ChevronUp,
	Eye,
	EyeOff,
	Layers,
	RotateCcw,
	Sparkles,
} from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { resolveCardBundle, resolvePackCoverUrl } from "../lib/card-scenes";
import { playCardSwipeSound, playPackRipSound, playSlabRevealSound } from "../lib/pack-sound";
import type { PackBeat, PackCardTextureSpec } from "../lib/pack-webgl";
import { resolveSingleDrawWinner, shuffle } from "../model/engine";
import type {
	ArtworkPackId,
	DrawFlow,
	DrawLot,
	DrawMode,
	FlipSlot,
	PairingRevealRecord,
	Participant,
	RigConfig,
	SingleDrawRecord,
} from "../model/types";
import { BoosterPack } from "./BoosterPack";
import { ParallaxFoilCard } from "./ParallaxFoilCard";
import "./pack-draw.css";

export interface PackDrawStageProps {
	mode: DrawMode;
	drawFlow: DrawFlow;
	artworkPack: ArtworkPackId;
	packCoverUrl: string;
	customArtworks: readonly string[];
	defaultBackMediaUrl: string;
	soundEnabled: boolean;
	participants: readonly Participant[];
	lots: readonly DrawLot[];
	allowRepeatSingle: boolean;
	rig: RigConfig;
	singleHistory: readonly SingleDrawRecord[];
	pairingPlan: Readonly<Record<string, string>>;
	pairingRevealed: readonly PairingRevealRecord[];
	flipDeck: readonly FlipSlot[];
	onUserAudioGesture?: () => void;
	onRecordSingleWinner: (record: SingleDrawRecord) => void;
	onRevealPairing: (fromId: string, toId: string) => void;
	onFlipCard: (slotIndex: number, personId: string) => void;
	onReset: () => void;
}

interface PackCardItem extends PackCardTextureSpec {
	backMediaUrl?: string;
	personaLabel?: string;
	archetype?: string;
	lore?: string;
	highlight: boolean;
	gradeCaption: string;
}

interface PreparedPackPayload {
	mode: DrawMode;
	/** 袋内预封装的完整卡组：同一套卡组直传 WebGL2 舞台，彻底消除抽后变卡与跨渲染器跳变。 */
	cards: PackCardItem[];
	winnerIndex: number;
	winnerCard: PackCardItem;
	singleRecord?: SingleDrawRecord;
	pairing?: { fromId: string; toId: string };
	flipSlotIndex?: number;
	flipPersonId?: string;
}

/**
 * 画廊级全视口 3D 拆卡包主舞台：
 * - 单一连续 WebGL2 3D 场景无缝串联「密封鼓胀铝箔包 → 银口探卡 → 手动 3D 弧线翻切 / 自动 3D CoverFlow 回廊」；
 * - 预封装卡组在开包前通过确定性键值锁定，免疫 StrictMode 重复洗牌，100% 杜绝抽后变卡；
 * - 中央主舞台自适应撑满视口黄金视觉区，底部「抽签记录 / 卡册」稳固贴底，彻底消除底部大片留白。
 */
export function PackDrawStage({
	mode,
	drawFlow,
	artworkPack,
	packCoverUrl,
	customArtworks,
	defaultBackMediaUrl,
	soundEnabled,
	participants,
	lots,
	allowRepeatSingle,
	rig,
	singleHistory,
	pairingPlan,
	pairingRevealed,
	flipDeck,
	onUserAudioGesture,
	onRecordSingleWinner,
	onRevealPairing,
	onFlipCard,
	onReset,
}: PackDrawStageProps) {
	const [packInstanceKey, setPackInstanceKey] = useState(0);
	const [actionSignal, setActionSignal] = useState(0);
	const [deckNextSignal, setDeckNextSignal] = useState(0);
	const [packBeat, setPackBeat] = useState<PackBeat>("sealed");
	const [deckRemaining, setDeckRemaining] = useState(0);

	// 最终揭晓展示卡（Beat 4：3D 立体透明亚克力双面评级壳）
	const [revealedCard, setRevealedCard] = useState<PackCardItem | null>(null);

	// 互抽配对与翻牌的当前抽签者与盲包编号选择
	const [selectedDrawerId, setSelectedDrawerId] = useState<string | null>(
		participants[0]?.id ?? null,
	);
	const [selectedSlotIndex, setSelectedSlotIndex] = useState<number | null>(null);
	const [showPairingSummary, setShowPairingSummary] = useState(false);
	const [showLotPool, setShowLotPool] = useState(false);

	const participantMap = useMemo(
		() => new Map(participants.map((p, idx) => [p.id, { person: p, index: idx }])),
		[participants],
	);
	const lotMap = useMemo(
		() => new Map(lots.map((l, idx) => [l.id, { lot: l, index: idx }])),
		[lots],
	);

	const artConfig = useMemo(
		() => ({
			artworkPack,
			packCoverUrl,
			customArtworks: [...customArtworks],
			defaultBackMediaUrl,
		}),
		[artworkPack, customArtworks, defaultBackMediaUrl, packCoverUrl],
	);
	const coverImageUrl = useMemo(() => resolvePackCoverUrl(artConfig), [artConfig]);

	const singleDrawnIds = useMemo(
		() => new Set(singleHistory.map((item) => item.winnerId)),
		[singleHistory],
	);
	const singleEligible = useMemo(
		() =>
			allowRepeatSingle
				? participants
				: participants.filter((p) => !singleDrawnIds.has(p.id)),
		[allowRepeatSingle, participants, singleDrawnIds],
	);

	const pairingDoneIds = useMemo(
		() => new Set(pairingRevealed.map((item) => item.fromId)),
		[pairingRevealed],
	);
	const flipDoneIds = useMemo(
		() =>
			new Set(
				flipDeck.map((slot) => slot.revealedById).filter((id): id is string => id !== null),
			),
		[flipDeck],
	);
	const unrevealedSlots = useMemo(
		() => flipDeck.filter((slot) => slot.revealedById === null),
		[flipDeck],
	);

	const resetStageLocal = useCallback(() => {
		setPackBeat("sealed");
		setDeckRemaining(0);
		setRevealedCard(null);
		setShowPairingSummary(false);
		setActionSignal(0);
		setDeckNextSignal(0);
		setPackInstanceKey((k) => k + 1);
	}, []);

	const structureKey = `${mode}:${participants.length}`;
	const prevStructureKeyRef = useRef(structureKey);
	useEffect(() => {
		if (prevStructureKeyRef.current === structureKey) return;
		prevStructureKeyRef.current = structureKey;
		resetStageLocal();
	}, [resetStageLocal, structureKey]);

	const prevSingleHistoryLenRef = useRef(singleHistory.length);
	useEffect(() => {
		const prev = prevSingleHistoryLenRef.current;
		prevSingleHistoryLenRef.current = singleHistory.length;
		if (prev > 0 && mode === "single" && singleHistory.length === 0 && packBeat === "sealed") {
			setRevealedCard(null);
			setActionSignal(0);
			setDeckNextSignal(0);
			setPackInstanceKey((k) => k + 1);
		}
	}, [mode, packBeat, singleHistory.length]);

	const prevPairingRevealedLenRef = useRef(pairingRevealed.length);
	useEffect(() => {
		const prev = prevPairingRevealedLenRef.current;
		prevPairingRevealedLenRef.current = pairingRevealed.length;
		if (
			prev > 0 &&
			mode === "pairing" &&
			pairingRevealed.length === 0 &&
			packBeat === "sealed"
		) {
			setRevealedCard(null);
			setShowPairingSummary(false);
			setActionSignal(0);
			setDeckNextSignal(0);
			setPackInstanceKey((k) => k + 1);
		}
	}, [mode, packBeat, pairingRevealed.length]);

	const prevFlipDoneSizeRef = useRef(flipDoneIds.size);
	useEffect(() => {
		const prev = prevFlipDoneSizeRef.current;
		prevFlipDoneSizeRef.current = flipDoneIds.size;
		if (prev > 0 && mode === "flip" && flipDoneIds.size === 0 && packBeat === "sealed") {
			setRevealedCard(null);
			setActionSignal(0);
			setDeckNextSignal(0);
			setPackInstanceKey((k) => k + 1);
		}
	}, [flipDoneIds.size, mode, packBeat]);

	const doneIdsForTurnMode = mode === "pairing" ? pairingDoneIds : flipDoneIds;
	const pendingTurnMembers = useMemo(
		() => participants.filter((p) => !doneIdsForTurnMode.has(p.id)),
		[doneIdsForTurnMode, participants],
	);
	const firstPendingMember = pendingTurnMembers[0] ?? null;

	useEffect(() => {
		if (mode === "single" || revealedCard || packBeat !== "sealed") return;
		if (!selectedDrawerId || doneIdsForTurnMode.has(selectedDrawerId)) {
			setSelectedDrawerId(firstPendingMember?.id ?? null);
		}
	}, [doneIdsForTurnMode, firstPendingMember, mode, packBeat, revealedCard, selectedDrawerId]);

	useEffect(() => {
		if (mode !== "flip") return;
		if (
			selectedSlotIndex === null ||
			!unrevealedSlots.some((slot) => slot.slotIndex === selectedSlotIndex)
		) {
			setSelectedSlotIndex(unrevealedSlots[0]?.slotIndex ?? null);
		}
	}, [mode, selectedSlotIndex, unrevealedSlots]);

	const currentDrawer = selectedDrawerId
		? (participantMap.get(selectedDrawerId)?.person ?? null)
		: null;

	/** 构造单人或互抽模式的袋内预封装卡组。 */
	const buildDeck = (
		winner: Participant,
		pool: readonly Participant[],
		subtitleForWinner: string,
		badgeForWinner: string,
		gradeCaption: string,
	): { cards: PackCardItem[]; winnerIndex: number; winnerCard: PackCardItem } => {
		const winnerMeta = participantMap.get(winner.id);
		const winnerNum = (winnerMeta?.index ?? 0) + 1;
		const winnerBundle = resolveCardBundle(
			winnerNum - 1,
			artConfig,
			winner.cardImageUrl,
			winner.backMediaUrl,
		);
		const winnerCard: PackCardItem = {
			id: `win-${winner.id}-${packInstanceKey}-${singleHistory.length}-${pairingRevealed.length}`,
			title: winner.name,
			badge: badgeForWinner,
			subtitle: subtitleForWinner,
			serial: String(winnerNum).padStart(2, "0"),
			...winnerBundle,
			highlight: true,
			gradeCaption,
		};

		const decoyLimit = drawFlow === "manual" ? 4 : 5;
		const others = shuffle(pool.filter((p) => p.id !== winner.id)).slice(0, decoyLimit);
		const decoyCards: PackCardItem[] = others.map((member, idx) => {
			const meta = participantMap.get(member.id);
			const memberNum = (meta?.index ?? idx) + 1;
			const bundle = resolveCardBundle(
				memberNum - 1,
				artConfig,
				member.cardImageUrl,
				member.backMediaUrl,
			);
			return {
				id: `deck-${member.id}-${packInstanceKey}-${idx}`,
				title: member.name,
				badge: drawFlow === "manual" ? `CARD ${idx + 1}/${others.length + 1}` : "CANDIDATE",
				subtitle: drawFlow === "manual" ? "划动或轻点翻下一张" : "候选卡牌",
				serial: String(memberNum).padStart(2, "0"),
				...bundle,
				highlight: false,
				gradeCaption,
			};
		});

		if (drawFlow === "auto" && decoyCards.length >= 2) {
			const insertAt = Math.min(
				decoyCards.length,
				Math.max(1, Math.floor(decoyCards.length * 0.55)),
			);
			// 自动回廊巡检期间保持中签卡与候选卡角标一致，避免提前剧透；停稳装入评级壳后再揭晓 SSR
			const carouselWinnerCard: PackCardItem = {
				...winnerCard,
				badge: "CANDIDATE",
				subtitle: "候选卡牌",
				highlight: false,
			};
			const arranged = [...decoyCards];
			arranged.splice(insertAt, 0, carouselWinnerCard);
			return { cards: arranged, winnerIndex: insertAt, winnerCard };
		}

		const ordered = [...decoyCards, winnerCard];
		return { cards: ordered, winnerIndex: ordered.length - 1, winnerCard };
	};

	// 确定性锁包键值：仅在「密封态 + 新包/配置变化」时生成一次并冻结，彻底免疫 StrictMode 重复洗牌与抽后变卡
	const packSeedKey = [
		mode,
		drawFlow,
		packInstanceKey,
		artworkPack,
		defaultBackMediaUrl,
		customArtworks.join(","),
		participants.map((p) => `${p.id}:${p.name}:${p.cardImageUrl ?? ""}`).join("|"),
		singleHistory.length,
		allowRepeatSingle ? "1" : "0",
		pairingRevealed.length,
		flipDoneIds.size,
		selectedDrawerId ?? "",
		selectedSlotIndex ?? "",
		rig.enabled ? "1" : "0",
		rig.singleTargetId,
		rig.singleTrigger,
		rig.singleTriggerRound,
		rig.flipPersonId,
		rig.flipLotId,
	].join("::");

	const lockedPackRef = useRef<{ key: string; payload: PreparedPackPayload | null }>({
		key: "",
		payload: null,
	});

	if (packBeat === "sealed" && !revealedCard && lockedPackRef.current.key !== packSeedKey) {
		let nextPayload: PreparedPackPayload | null = null;

		if (mode === "single" && singleEligible.length > 0) {
			const nextRound = singleHistory.length + 1;
			const winnerId = resolveSingleDrawWinner(
				singleEligible.map((p) => p.id),
				nextRound,
				rig,
			);
			const winner = singleEligible.find((p) => p.id === winnerId);
			if (winner) {
				const record: SingleDrawRecord = {
					round: nextRound,
					winnerId: winner.id,
					winnerName: winner.name,
					timestamp: Date.now(),
				};
				const built = buildDeck(
					winner,
					singleEligible.length >= 2 ? singleEligible : participants,
					`第 ${nextRound} 轮抽中`,
					"SELECTED · SSR",
					`#${String(nextRound).padStart(2, "0")}`,
				);
				nextPayload = { mode: "single", ...built, singleRecord: record };
			}
		} else if (mode === "pairing" && currentDrawer && !pairingDoneIds.has(currentDrawer.id)) {
			const targetId = pairingPlan[currentDrawer.id];
			const target = targetId ? participantMap.get(targetId)?.person : undefined;
			if (target) {
				const order = pairingRevealed.length + 1;
				const poolExcludingSelf = participants.filter((p) => p.id !== currentDrawer.id);
				const built = buildDeck(
					target,
					poolExcludingSelf,
					`${currentDrawer.name} 抽到了`,
					"PAIRING · SSR",
					`#${String(order).padStart(2, "0")}`,
				);
				nextPayload = {
					mode: "pairing",
					...built,
					pairing: { fromId: currentDrawer.id, toId: target.id },
				};
			}
		} else if (mode === "flip" && currentDrawer && selectedSlotIndex !== null) {
			const slot = flipDeck[selectedSlotIndex];
			if (slot && slot.revealedById === null) {
				const isRiggedHit =
					rig.enabled &&
					currentDrawer.id === rig.flipPersonId &&
					flipDeck.some((s) => s.lotId === rig.flipLotId && s.revealedById === null);
				const expectedLotId = isRiggedHit ? rig.flipLotId : slot.lotId;
				const fallbackLot =
					lotMap.get(expectedLotId) ??
					lotMap.get(lots.find((l) => l.id !== rig.flipLotId)?.id ?? lots[0].id);
				const isFocus = Boolean(fallbackLot?.lot.accent);
				const bundle = resolveCardBundle(
					isFocus ? 0 : selectedSlotIndex + 1,
					artConfig,
					currentDrawer.cardImageUrl,
					currentDrawer.backMediaUrl,
				);
				const card: PackCardItem = {
					id: `flip-${selectedSlotIndex}-${currentDrawer.id}`,
					title: fallbackLot?.lot.label ?? "—",
					badge: isFocus ? "FOCUS · SSR" : "SIGN · FOIL",
					subtitle: `${currentDrawer.name} 拆开 #${String(selectedSlotIndex + 1).padStart(2, "0")} 号盲包`,
					serial: String(selectedSlotIndex + 1).padStart(2, "0"),
					...bundle,
					highlight: isFocus,
					gradeCaption: `#${String(selectedSlotIndex + 1).padStart(2, "0")}`,
				};
				nextPayload = {
					mode: "flip",
					cards: [card],
					winnerIndex: 0,
					winnerCard: card,
					flipSlotIndex: selectedSlotIndex,
					flipPersonId: currentDrawer.id,
				};
			}
		}

		lockedPackRef.current = { key: packSeedKey, payload: nextPayload };
	}

	const currentPack = lockedPackRef.current.payload;

	/** 整个 WebGL2 拆包/翻切/回廊演出完成：无缝衔接 Beat 4 双面 3D 亚克力评级壳。 */
	const handlePackComplete = useCallback(() => {
		const payload = lockedPackRef.current.payload;
		if (!payload) return;
		setPackBeat("sealed");
		setDeckRemaining(0);
		setRevealedCard(payload.winnerCard);

		if (payload.mode === "flip") {
			if (payload.flipSlotIndex !== undefined && payload.flipPersonId) {
				onFlipCard(payload.flipSlotIndex, payload.flipPersonId);
			}
		} else {
			if (payload.singleRecord) {
				onRecordSingleWinner({ ...payload.singleRecord, timestamp: Date.now() });
			}
			if (payload.pairing) {
				onRevealPairing(payload.pairing.fromId, payload.pairing.toId);
			}
		}
		if (soundEnabled) playSlabRevealSound();
	}, [onFlipCard, onRecordSingleWinner, onRevealPairing, soundEnabled]);

	// 翻牌模式对齐真实 deck 结果
	useEffect(() => {
		if (mode !== "flip" || !revealedCard || !currentDrawer) return;
		const actualSlot = flipDeck.find((s) => s.revealedById === currentDrawer.id);
		if (!actualSlot) return;
		const actualLot = lotMap.get(actualSlot.lotId);
		if (!actualLot) return;
		if (revealedCard.title !== actualLot.lot.label) {
			const bundle = resolveCardBundle(
				actualLot.lot.accent ? 0 : actualSlot.slotIndex + 1,
				artConfig,
				currentDrawer.cardImageUrl,
				currentDrawer.backMediaUrl,
			);
			setRevealedCard((prev) =>
				prev
					? {
							...prev,
							title: actualLot.lot.label,
							badge: actualLot.lot.accent ? "FOCUS · SSR" : "SIGN · FOIL",
							...bundle,
							highlight: actualLot.lot.accent,
						}
					: null,
			);
		}
	}, [artConfig, currentDrawer, flipDeck, lotMap, mode, revealedCard]);

	const handlePrimaryPackAction = () => {
		if (revealedCard) return;
		if (packBeat === "deck") {
			onUserAudioGesture?.();
			setDeckNextSignal((s) => s + 1);
			return;
		}
		if (packBeat === "sealed" || packBeat === "mouth") {
			onUserAudioGesture?.();
			setActionSignal((s) => s + 1);
		}
	};

	const handleNextPack = () => {
		setRevealedCard(null);
		setPackBeat("sealed");
		setDeckRemaining(0);
		setActionSignal(0);
		setDeckNextSignal(0);
		setPackInstanceKey((k) => k + 1);
		if (mode === "pairing") {
			const nextPending = participants.find((p) => !pairingDoneIds.has(p.id));
			setSelectedDrawerId(nextPending?.id ?? null);
		} else if (mode === "flip") {
			const nextPending = participants.find((p) => !flipDoneIds.has(p.id));
			setSelectedDrawerId(nextPending?.id ?? null);
		}
	};

	const isBusyAnimating =
		packBeat === "tearing" || packBeat === "extracting" || packBeat === "carousel";
	const isPairingAllDone =
		mode === "pairing" &&
		pairingRevealed.length >= participants.length &&
		!revealedCard &&
		packBeat === "sealed";
	const isFlipAllDone =
		mode === "flip" &&
		flipDoneIds.size >= participants.length &&
		!revealedCard &&
		packBeat === "sealed";
	const isSingleExhausted =
		mode === "single" && singleEligible.length === 0 && !revealedCard && packBeat === "sealed";
	const isAllDone = isPairingAllDone || isFlipAllDone || isSingleExhausted;

	const packDisabled =
		(mode === "single" && singleEligible.length === 0) ||
		(mode === "pairing" && !currentDrawer) ||
		(mode === "flip" && (!currentDrawer || selectedSlotIndex === null));

	const packSublabel = useMemo(() => {
		if (mode === "single") {
			return `ROUND ${String(singleHistory.length + 1).padStart(2, "0")} · ${singleEligible.length} IN POOL`;
		}
		if (mode === "pairing") {
			return currentDrawer ? `FOR ${currentDrawer.name}` : "ALL OPENED";
		}
		return currentDrawer
			? `PACK #${String((selectedSlotIndex ?? 0) + 1).padStart(2, "0")} · ${currentDrawer.name}`
			: "ALL OPENED";
	}, [currentDrawer, mode, selectedSlotIndex, singleEligible.length, singleHistory.length]);

	const selectorLocked = revealedCard !== null || packBeat !== "sealed";

	return (
		<div className="flex flex-1 flex-col justify-between gap-4">
			{/* 互抽 / 翻牌模式顶部的精简控制条 */}
			{mode !== "single" ? (
				<div className="mx-auto flex w-full max-w-5xl shrink-0 flex-col gap-3 rounded-2xl border border-border/70 bg-card/65 px-4 py-3">
					<div className="flex flex-wrap items-center justify-between gap-3">
						<div className="flex flex-wrap items-center gap-2.5">
							<span className="font-medium text-muted-foreground text-xs">
								{mode === "pairing" ? "当前抽签者" : "当前翻牌者"}
							</span>
							{!isAllDone && currentDrawer ? (
								<Select
									value={selectedDrawerId ?? ""}
									disabled={selectorLocked}
									onValueChange={(value) => setSelectedDrawerId(value)}
								>
									<SelectTrigger
										className="h-8 w-44 text-xs"
										aria-label={
											mode === "pairing" ? "选择当前抽签者" : "选择当前翻牌者"
										}
									>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{participants.map((person, index) => {
											const done = doneIdsForTurnMode.has(person.id);
											return (
												<SelectItem
													key={person.id}
													value={person.id}
													disabled={done}
												>
													{String(index + 1).padStart(2, "0")} ·{" "}
													{person.name}
													{done ? "（已拆）" : ""}
												</SelectItem>
											);
										})}
									</SelectContent>
								</Select>
							) : (
								<span className="font-medium text-foreground text-sm">
									全员已完成
								</span>
							)}
						</div>
						<span className="font-mono text-muted-foreground text-xs tabular-nums">
							已拆 {doneIdsForTurnMode.size} / {participants.length}
						</span>
					</div>

					{mode === "flip" && !isFlipAllDone ? (
						<div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2.5">
							<span className="mr-1 text-muted-foreground text-xs">
								选择盲包编号:
							</span>
							{flipDeck.map((slot) => {
								const isUsed = slot.revealedById !== null;
								const isPicked = !isUsed && selectedSlotIndex === slot.slotIndex;
								const owner = slot.revealedById
									? participantMap.get(slot.revealedById)?.person
									: undefined;
								return (
									<button
										key={slot.slotIndex}
										type="button"
										disabled={isUsed || selectorLocked}
										title={
											owner
												? `#${slot.slotIndex + 1} 已由 ${owner.name} 拆开`
												: `选择 #${slot.slotIndex + 1} 号盲包`
										}
										onClick={() => setSelectedSlotIndex(slot.slotIndex)}
										className={cn(
											"h-7 min-w-9 rounded-lg border px-2 font-mono text-xs tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
											isPicked
												? "border-primary bg-primary text-primary-foreground"
												: isUsed
													? "border-border/40 bg-muted/50 text-muted-foreground line-through opacity-50"
													: "border-border/80 bg-background text-foreground hover:border-primary-hover",
										)}
									>
										{String(slot.slotIndex + 1).padStart(2, "0")}
									</button>
								);
							})}
						</div>
					) : null}
				</div>
			) : null}

			{/* 自适应全视口中央 3D 拆卡剧场（上下黄金居中，彻底释放大屏画廊空间） */}
			<div className="v-pack-stage relative flex min-h-132 flex-1 flex-col items-center justify-center overflow-visible">
				<div className="relative flex w-full flex-1 items-center justify-center overflow-visible">
					{revealedCard ? (
						<motion.div
							key={revealedCard.id}
							initial={{ opacity: 0.78, scale: 0.96, y: 6 }}
							animate={{ opacity: 1, scale: 1, y: 0 }}
							transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
							className="flex flex-col items-center"
						>
							<ParallaxFoilCard
								{...revealedCard}
								graded={mode !== "flip" || revealedCard.highlight}
								onFlipSound={() => {
									if (soundEnabled) playCardSwipeSound();
								}}
							/>
							<div className="v-stage-floor-shadow mt-5 h-4 w-64 rounded-full" />
						</motion.div>
					) : isAllDone ? (
						<div className="flex max-w-sm flex-col items-center gap-4 text-center">
							<div className="flex size-16 items-center justify-center rounded-2xl border border-border bg-muted/50 text-primary">
								<Sparkles {...iconProps(24)} />
							</div>
							<div className="flex flex-col gap-1">
								<p className="font-semibold text-foreground text-xl">
									{mode === "single"
										? `全部 ${participants.length} 位成员均已抽完`
										: mode === "pairing"
											? `全部 ${participants.length} 人互抽卡包已拆完`
											: `全部 ${participants.length} 包签文均已拆封`}
								</p>
								<p className="text-muted-foreground text-sm">
									点击下方按钮重新洗牌开启下一轮
								</p>
							</div>
							<div className="flex flex-wrap items-center justify-center gap-2">
								{mode === "pairing" ? (
									<Button
										variant="primary"
										size="md"
										className="rounded-full"
										leftIcon={
											showPairingSummary ? (
												<EyeOff {...iconProps(16)} />
											) : (
												<Eye {...iconProps(16)} />
											)
										}
										onClick={() => setShowPairingSummary((prev) => !prev)}
									>
										{showPairingSummary ? "隐藏配对总览" : "展开全部配对"}
									</Button>
								) : null}
								<Button
									variant="outline"
									size="md"
									className="rounded-full"
									leftIcon={<RotateCcw {...iconProps(16)} />}
									onClick={onReset}
								>
									重新开始
								</Button>
							</div>
						</div>
					) : (
						<motion.div
							key={`${mode}-${packInstanceKey}-${selectedDrawerId ?? ""}-${selectedSlotIndex ?? ""}`}
							initial={
								packInstanceKey === 0 ? false : { opacity: 0, y: 8, scale: 0.97 }
							}
							animate={{ opacity: 1, y: 0, scale: 1 }}
							transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
							className="flex h-full w-full items-center justify-center"
						>
							<BoosterPack
								sublabel={packSublabel}
								coverImageUrl={coverImageUrl}
								cards={currentPack?.cards ?? []}
								winnerIndex={currentPack?.winnerIndex ?? 0}
								drawFlow={drawFlow}
								actionSignal={actionSignal}
								deckNextSignal={deckNextSignal}
								disabled={packDisabled}
								onBeatChange={setPackBeat}
								onRemainingChange={setDeckRemaining}
								onRipStart={() => {
									onUserAudioGesture?.();
									if (soundEnabled) playPackRipSound();
								}}
								onCardSlide={() => {
									if (soundEnabled) playCardSwipeSound();
								}}
								onCardFlick={() => {
									if (soundEnabled) playCardSwipeSound();
								}}
								onComplete={handlePackComplete}
							/>
						</motion.div>
					)}
				</div>

				{/* 固定高度底部交互控制栏（全程零高度抖动，无突兀灰框转圈） */}
				<div className="z-20 flex h-18 w-full shrink-0 flex-col items-center justify-center gap-1.5">
					{revealedCard ? (
						<>
							<Button
								variant="primary"
								size="lg"
								className="w-52 rounded-full"
								disabled={mode === "single" && singleEligible.length === 0}
								leftIcon={
									mode === "pairing" ? (
										<EyeOff {...iconProps(16)} />
									) : mode === "flip" ? (
										<Check {...iconProps(16)} />
									) : (
										<Sparkles {...iconProps(16)} />
									)
								}
								onClick={handleNextPack}
							>
								{mode === "single"
									? "再抽一包"
									: mode === "pairing"
										? pairingRevealed.length >= participants.length
											? "收起并完成本轮"
											: "我记住了，换下一位"
										: flipDoneIds.size >= participants.length
											? "收入卡册并完成"
											: "收入卡册，换下一位"}
							</Button>
							<span className="text-muted-foreground text-[11px]">
								悬停看 3D 分层视差 · 点击或左右拖动翻面查看特写银箔逆面
							</span>
						</>
					) : isAllDone ? (
						<p className="text-muted-foreground text-xs">本轮卡包已全部拆封</p>
					) : packBeat === "deck" ? (
						<>
							<Button
								variant="primary"
								size="md"
								className="rounded-full px-6"
								disabled={deckRemaining === 0}
								leftIcon={<Layers {...iconProps(16)} />}
								onClick={handlePrimaryPackAction}
							>
								{deckRemaining > 0
									? `翻开下一张（剩 ${deckRemaining} 张）`
									: "压轴卡揭晓中..."}
							</Button>
							<span className="text-muted-foreground text-[11px]">
								左右拖划或轻点卡面即可 3D 弧线翻切，最后一张为本轮中签卡
							</span>
						</>
					) : isBusyAnimating || (packBeat === "mouth" && drawFlow === "auto") ? (
						<span className="rounded-full border border-border/70 bg-card/80 px-4 py-1.5 font-medium text-muted-foreground text-xs tracking-wide">
							{packBeat === "carousel"
								? "3D 立体回廊巡检定格中..."
								: packBeat === "extracting"
									? "卡堆滑出中..."
									: "撕开铝箔封条中..."}
						</span>
					) : (
						<>
							<Button
								variant="primary"
								size="lg"
								className="w-52 rounded-full"
								disabled={packDisabled}
								leftIcon={<Sparkles {...iconProps(16)} />}
								onClick={handlePrimaryPackAction}
							>
								{packBeat === "mouth"
									? "抽出卡堆"
									: mode === "single"
										? singleHistory.length === 0
											? "开始抽签"
											: "再抽一包"
										: mode === "pairing"
											? "拆包抽取"
											: "拆开此盲包"}
							</Button>
							<span className="text-muted-foreground text-[11px]">
								{packBeat === "mouth"
									? "按住银色开口探出的彩虹卡堆向上拖出，或轻点抽出"
									: drawFlow === "manual"
										? "左右划撕顶部粉红封条（可按压袋肚），撕开后亲手向上抽出卡堆"
										: "点击按钮或轻点卡包，撕开盲包并开启 3D 立体回廊自动抽卡"}
							</span>
						</>
					)}
				</div>
			</div>

			{/* 贴底停靠记录区 / 卡册区（mt-auto 锚定视口底部，消除下方大片空白） */}
			{mode === "single" ? (
				<div className="mx-auto mt-auto min-h-22 w-full max-w-5xl shrink-0 rounded-2xl border border-border/70 bg-card/65 px-4 py-3.5">
					<div className="mb-2.5 flex h-7 items-center justify-between gap-2">
						<div className="flex items-center gap-2">
							<span className="font-medium text-muted-foreground text-xs">
								抽签记录
							</span>
							<span className="font-mono text-muted-foreground text-xs tabular-nums">
								共 {singleHistory.length} 名
							</span>
						</div>
						<Button
							variant="ghost"
							size="sm"
							disabled={singleHistory.length === 0 || packBeat !== "sealed"}
							leftIcon={<RotateCcw {...iconProps(14)} />}
							onClick={onReset}
						>
							清空记录
						</Button>
					</div>
					{singleHistory.length === 0 ? (
						<p className="text-muted-foreground text-xs">暂无抽签记录</p>
					) : (
						<div className="flex flex-wrap gap-2">
							{singleHistory.map((item) => (
								<span
									key={`${item.round}-${item.timestamp}`}
									className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-background px-3 py-1 text-foreground text-xs"
								>
									<span className="font-mono text-muted-foreground">
										#{item.round}
									</span>
									<span className="font-medium">{item.winnerName}</span>
								</span>
							))}
						</div>
					)}
				</div>
			) : mode === "pairing" && isPairingAllDone && showPairingSummary ? (
				<div className="mx-auto mt-auto w-full max-w-5xl shrink-0 rounded-2xl border border-border/70 bg-card/70 p-4">
					<p className="mb-3 font-medium text-muted-foreground text-xs">本轮配对总览</p>
					<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
						{pairingRevealed.map((item) => (
							<div
								key={item.fromId}
								className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-background px-4 py-2.5 text-sm"
							>
								<span className="truncate font-medium text-foreground">
									{item.fromName}
								</span>
								<ArrowRight {...iconProps(14, "shrink-0 text-muted-foreground")} />
								<span className="truncate font-semibold text-primary">
									{item.toName}
								</span>
							</div>
						))}
					</div>
				</div>
			) : mode === "flip" ? (
				<div className="mx-auto mt-auto flex w-full max-w-5xl shrink-0 flex-col gap-3 rounded-2xl border border-border/70 bg-card/65 p-4">
					<div className="flex h-7 items-center justify-between gap-2">
						<button
							type="button"
							onClick={() => setShowLotPool((prev) => !prev)}
							className="inline-flex items-center gap-1.5 rounded-lg px-1 py-1 text-muted-foreground text-xs transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							{showLotPool ? (
								<ChevronUp {...iconProps(14)} />
							) : (
								<ChevronDown {...iconProps(14)} />
							)}
							已拆卡册（{flipDoneIds.size}/{participants.length}）·{" "}
							{showLotPool ? "收起签文池" : "查看全部签文池"}
						</button>
						<Button
							variant="ghost"
							size="sm"
							disabled={flipDoneIds.size === 0}
							leftIcon={<RotateCcw {...iconProps(14)} />}
							onClick={onReset}
						>
							重新洗牌
						</Button>
					</div>

					{flipDoneIds.size > 0 ? (
						<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
							{flipDeck
								.filter((slot) => slot.revealedById !== null)
								.map((slot) => {
									const lot = lotMap.get(slot.lotId)?.lot;
									const owner = slot.revealedById
										? participantMap.get(slot.revealedById)?.person
										: undefined;
									return (
										<div
											key={slot.slotIndex}
											className={cn(
												"flex flex-col gap-1 rounded-xl border px-3 py-2",
												lot?.accent
													? "border-primary/50 bg-primary/8"
													: "border-border/70 bg-background",
											)}
										>
											<span className="truncate font-semibold text-foreground text-xs">
												{lot?.label ?? "—"}
											</span>
											<span className="truncate text-muted-foreground text-[11px]">
												#{String(slot.slotIndex + 1).padStart(2, "0")} ·{" "}
												{owner?.name ?? "—"}
											</span>
										</div>
									);
								})}
						</div>
					) : null}

					{showLotPool ? (
						<div className="flex flex-wrap gap-1.5 border-t border-border/60 pt-2.5">
							{lots.map((lot) => (
								<Tag
									key={lot.id}
									tone={lot.accent ? "accent" : "neutral"}
									size="sm"
								>
									{lot.label}
								</Tag>
							))}
						</div>
					) : null}
				</div>
			) : null}
		</div>
	);
}
