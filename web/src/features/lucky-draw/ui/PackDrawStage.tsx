import { Button, iconProps, Tag } from "@violet/ui";
import { cn } from "cn";
import {
	ArrowRight,
	Check,
	ChevronDown,
	ChevronUp,
	Eye,
	EyeOff,
	Layers,
	Maximize2,
	Minimize2,
	RotateCcw,
	Shield,
	Sparkles,
	Volume2,
	VolumeX,
} from "lucide-react";
import { AnimatePresence, motion, type PanInfo } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { resolveCardImageUrl, resolvePackCoverUrl } from "../lib/card-scenes";
import { playCardSwipeSound, playPackRipSound, playSlabRevealSound } from "../lib/pack-sound";
import { buildSinglePackCards, resolveSingleDrawWinner } from "../model/engine";
import type {
	ArtworkPackId,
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
	artworkPack: ArtworkPackId;
	packCoverUrl: string;
	customArtworks: readonly string[];
	participants: readonly Participant[];
	lots: readonly DrawLot[];
	allowRepeatSingle: boolean;
	rig: RigConfig;
	singleHistory: readonly SingleDrawRecord[];
	pairingPlan: Readonly<Record<string, string>>;
	pairingRevealed: readonly PairingRevealRecord[];
	flipDeck: readonly FlipSlot[];
	onRecordSingleWinner: (record: SingleDrawRecord) => void;
	onRevealPairing: (fromId: string, toId: string) => void;
	onFlipCard: (slotIndex: number, personId: string) => void;
	onReset: () => void;
}

interface PackCardItem {
	id: string;
	title: string;
	badge: string;
	subtitle: string;
	serial: string;
	imageUrl: string;
	highlight: boolean;
	gradeCaption: string;
}

interface ExitingCardState {
	card: PackCardItem;
	direction: -1 | 1;
}

/** 堆叠在底层的卡片轻微扇形偏移角度，露出真实的彩虹厚边。 */
const STACK_OFFSETS = [
	{ x: 5, y: 3, rot: 1.8, scale: 0.98 },
	{ x: -5, y: 6, rot: -2.1, scale: 0.96 },
	{ x: 7, y: 9, rot: 2.8, scale: 0.94 },
] as const;

/**
 * 画廊级 3D 拆卡包主舞台：
 * - 纯净留白画布，锁定固定高度实现零布局抖动；
 * - 完整演绎「铝箔卷曲剥离 → 顶出卡堆 & 袋身滑落 → 3D 弧线绕飞切卡 → 放大细看 → 装入立体亚克力评级壳」；
 * - 无缝兼容单人抽选、多人互抽配对、轮流翻牌三种模式与必中规则。
 */
export function PackDrawStage({
	mode,
	artworkPack,
	packCoverUrl,
	customArtworks,
	participants,
	lots,
	allowRepeatSingle,
	rig,
	singleHistory,
	pairingPlan,
	pairingRevealed,
	flipDeck,
	onRecordSingleWinner,
	onRevealPairing,
	onFlipCard,
	onReset,
}: PackDrawStageProps) {
	const [soundEnabled, setSoundEnabled] = useState(true);
	const [packInstanceKey, setPackInstanceKey] = useState(0);

	// 单人抽选卡堆状态
	const [openedCards, setOpenedCards] = useState<PackCardItem[]>([]);
	const [cardCursor, setCardCursor] = useState(0);
	const [exitingCard, setExitingCard] = useState<ExitingCardState | null>(null);
	const [pendingSingleRecord, setPendingSingleRecord] = useState<SingleDrawRecord | null>(null);

	// 放大细看与评级壳切换态
	const [zoomed, setZoomed] = useState(false);
	const [slabEncased, setSlabEncased] = useState(false);

	// 互抽配对与翻牌状态
	const [selectedDrawerId, setSelectedDrawerId] = useState<string | null>(
		participants[0]?.id ?? null,
	);
	const [selectedSlotIndex, setSelectedSlotIndex] = useState<number | null>(null);
	const [activePairingCard, setActivePairingCard] = useState<PackCardItem | null>(null);
	const [activeFlipCard, setActiveFlipCard] = useState<PackCardItem | null>(null);
	const [showPairingSummary, setShowPairingSummary] = useState(false);
	const [showLotPool, setShowLotPool] = useState(false);

	const slabTimerRef = useRef<number | null>(null);
	const exitTimerRef = useRef<number | null>(null);

	useEffect(() => {
		return () => {
			if (slabTimerRef.current !== null) window.clearTimeout(slabTimerRef.current);
			if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
		};
	}, []);

	const participantMap = useMemo(
		() => new Map(participants.map((p, idx) => [p.id, { person: p, index: idx }])),
		[participants],
	);
	const lotMap = useMemo(
		() => new Map(lots.map((l, idx) => [l.id, { lot: l, index: idx }])),
		[lots],
	);

	// 单人候选池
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

	// 互抽与翻牌已完成集合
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

	const clearPendingTimers = useCallback(() => {
		if (slabTimerRef.current !== null) {
			window.clearTimeout(slabTimerRef.current);
			slabTimerRef.current = null;
		}
		if (exitTimerRef.current !== null) {
			window.clearTimeout(exitTimerRef.current);
			exitTimerRef.current = null;
		}
	}, []);

	/** 压轴卡先以裸卡高光震撼亮相，短暂停顿后自动「咔哒」滑入立体亚克力评级壳。 */
	const scheduleSlabEncase = (immediate = false) => {
		if (slabTimerRef.current !== null) {
			window.clearTimeout(slabTimerRef.current);
		}
		if (immediate) {
			setSlabEncased(true);
			if (soundEnabled) playSlabRevealSound();
			return;
		}
		setSlabEncased(false);
		slabTimerRef.current = window.setTimeout(() => {
			setSlabEncased(true);
			if (soundEnabled) playSlabRevealSound();
		}, 620);
	};

	// 切换模式或调整人数时重置内部舞台态
	const structureKey = `${mode}:${participants.length}`;
	useEffect(() => {
		if (!structureKey) return;
		clearPendingTimers();
		setOpenedCards([]);
		setCardCursor(0);
		setExitingCard(null);
		setPendingSingleRecord(null);
		setActivePairingCard(null);
		setActiveFlipCard(null);
		setShowPairingSummary(false);
		setZoomed(false);
		setSlabEncased(false);
		setPackInstanceKey((k) => k + 1);
	}, [clearPendingTimers, structureKey]);

	useEffect(() => {
		if (mode === "single" && singleHistory.length === 0) {
			setOpenedCards([]);
			setCardCursor(0);
			setExitingCard(null);
			setPendingSingleRecord(null);
			setZoomed(false);
			setSlabEncased(false);
			setPackInstanceKey((k) => k + 1);
		}
	}, [mode, singleHistory.length]);

	useEffect(() => {
		if (mode === "pairing" && pairingRevealed.length === 0) {
			setActivePairingCard(null);
			setShowPairingSummary(false);
			setZoomed(false);
			setSlabEncased(false);
			setPackInstanceKey((k) => k + 1);
		}
	}, [mode, pairingRevealed.length]);

	useEffect(() => {
		if (mode === "flip" && flipDoneIds.size === 0) {
			setActiveFlipCard(null);
			setZoomed(false);
			setSlabEncased(false);
			setPackInstanceKey((k) => k + 1);
		}
	}, [mode, flipDoneIds.size]);

	const doneIdsForTurnMode = mode === "pairing" ? pairingDoneIds : flipDoneIds;
	const firstPendingMember = useMemo(
		() => participants.find((p) => !doneIdsForTurnMode.has(p.id)) ?? null,
		[doneIdsForTurnMode, participants],
	);

	useEffect(() => {
		if (mode === "single" || activePairingCard || activeFlipCard) return;
		if (!selectedDrawerId || doneIdsForTurnMode.has(selectedDrawerId)) {
			setSelectedDrawerId(firstPendingMember?.id ?? null);
		}
	}, [
		activeFlipCard,
		activePairingCard,
		doneIdsForTurnMode,
		firstPendingMember,
		mode,
		selectedDrawerId,
	]);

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

	const artConfig = useMemo(
		() => ({
			artworkPack,
			packCoverUrl,
			customArtworks: [...customArtworks],
		}),
		[artworkPack, customArtworks, packCoverUrl],
	);

	const coverImageUrl = useMemo(() => resolvePackCoverUrl(artConfig), [artConfig]);

	// 预先决定撕开卡包时袋口顶出的首张插画预览（视觉无跳变）
	const peekImageUrl = useMemo(() => {
		if (mode === "flip" && selectedSlotIndex !== null) {
			return resolveCardImageUrl(selectedSlotIndex, artConfig);
		}
		if (mode === "pairing" && currentDrawer) {
			const idx = participantMap.get(currentDrawer.id)?.index ?? 0;
			return resolveCardImageUrl(idx + 1, artConfig);
		}
		return resolveCardImageUrl(singleHistory.length + 1, artConfig);
	}, [artConfig, currentDrawer, mode, participantMap, selectedSlotIndex, singleHistory.length]);

	// —— 撕开铝箔袋完成，卡堆接管舞台 ——
	const handlePackRipped = () => {
		setZoomed(false);

		if (mode === "single") {
			if (singleEligible.length === 0) return;
			const nextRound = singleHistory.length + 1;
			const winnerId = resolveSingleDrawWinner(
				singleEligible.map((p) => p.id),
				nextRound,
				rig,
			);
			const packMembers = buildSinglePackCards(singleEligible, winnerId, 5);
			const winner = packMembers[packMembers.length - 1];
			if (!winner) return;

			const record: SingleDrawRecord = {
				round: nextRound,
				winnerId: winner.id,
				winnerName: winner.name,
				timestamp: Date.now(),
			};

			const cards: PackCardItem[] = packMembers.map((member, idx) => {
				const isFinal = idx === packMembers.length - 1;
				const meta = participantMap.get(member.id);
				const memberNum = (meta?.index ?? idx) + 1;
				return {
					id: `${nextRound}-${member.id}-${idx}`,
					title: member.name,
					badge: isFinal ? "SELECTED · SSR" : `CARD ${idx + 1}/${packMembers.length}`,
					subtitle: isFinal ? `第 ${nextRound} 轮抽中` : "划走或点击翻阅下一张",
					serial: String(memberNum).padStart(2, "0"),
					imageUrl: resolveCardImageUrl(memberNum - 1, artConfig, member.cardImageUrl),
					highlight: isFinal,
					gradeCaption: `#${String(nextRound).padStart(2, "0")}`,
				};
			});

			setOpenedCards(cards);
			setCardCursor(0);
			setExitingCard(null);
			if (cards.length === 1) {
				onRecordSingleWinner(record);
				setPendingSingleRecord(null);
				scheduleSlabEncase(false);
			} else {
				setSlabEncased(false);
				setPendingSingleRecord(record);
			}
			return;
		}

		if (mode === "pairing") {
			if (!currentDrawer || pairingDoneIds.has(currentDrawer.id)) return;
			const targetId = pairingPlan[currentDrawer.id];
			const targetMeta = targetId ? participantMap.get(targetId) : undefined;
			if (!targetMeta) return;

			const order = pairingRevealed.length + 1;
			onRevealPairing(currentDrawer.id, targetMeta.person.id);

			setActivePairingCard({
				id: `pair-${currentDrawer.id}-${targetMeta.person.id}`,
				title: targetMeta.person.name,
				badge: "PAIRING · SSR",
				subtitle: `${currentDrawer.name} 抽到了`,
				serial: String(targetMeta.index + 1).padStart(2, "0"),
				imageUrl: resolveCardImageUrl(
					targetMeta.index,
					artConfig,
					targetMeta.person.cardImageUrl,
				),
				highlight: true,
				gradeCaption: `#${String(order).padStart(2, "0")}`,
			});
			scheduleSlabEncase(false);
			return;
		}

		if (mode === "flip") {
			if (!currentDrawer || selectedSlotIndex === null) return;
			const slot = flipDeck[selectedSlotIndex];
			if (!slot || slot.revealedById !== null) return;

			const isRiggedHit =
				rig.enabled &&
				currentDrawer.id === rig.flipPersonId &&
				flipDeck.some((s) => s.lotId === rig.flipLotId && s.revealedById === null);
			const expectedLotId = isRiggedHit ? rig.flipLotId : slot.lotId;

			onFlipCard(selectedSlotIndex, currentDrawer.id);

			const fallbackLot =
				lotMap.get(expectedLotId) ??
				lotMap.get(lots.find((l) => l.id !== rig.flipLotId)?.id ?? lots[0].id);
			const isFocus = Boolean(fallbackLot?.lot.accent);

			setActiveFlipCard({
				id: `flip-${selectedSlotIndex}-${currentDrawer.id}`,
				title: fallbackLot?.lot.label ?? "—",
				badge: isFocus ? "FOCUS · SSR" : "SIGN · FOIL",
				subtitle: `${currentDrawer.name} 拆开 #${String(selectedSlotIndex + 1).padStart(2, "0")} 号盲包`,
				serial: String(selectedSlotIndex + 1).padStart(2, "0"),
				imageUrl: resolveCardImageUrl(
					isFocus ? 0 : selectedSlotIndex + 1,
					artConfig,
					currentDrawer.cardImageUrl,
				),
				highlight: isFocus,
				gradeCaption: `#${String(selectedSlotIndex + 1).padStart(2, "0")}`,
			});
			if (isFocus) {
				scheduleSlabEncase(false);
			} else {
				setSlabEncased(false);
				if (soundEnabled) playCardSwipeSound();
			}
		}
	};

	// 翻牌模式对齐真实 deck 结果（保护性互换时同步最新签文）
	useEffect(() => {
		if (mode !== "flip" || !activeFlipCard || !currentDrawer) return;
		const actualSlot = flipDeck.find((s) => s.revealedById === currentDrawer.id);
		if (!actualSlot) return;
		const actualLot = lotMap.get(actualSlot.lotId);
		if (!actualLot) return;
		if (activeFlipCard.title !== actualLot.lot.label) {
			setActiveFlipCard((prev) =>
				prev
					? {
							...prev,
							title: actualLot.lot.label,
							badge: actualLot.lot.accent ? "FOCUS · SSR" : "SIGN · FOIL",
							imageUrl: resolveCardImageUrl(
								actualLot.lot.accent ? 0 : actualSlot.slotIndex + 1,
								artConfig,
								currentDrawer.cardImageUrl,
							),
							highlight: actualLot.lot.accent,
						}
					: null,
			);
		}
	}, [activeFlipCard, artConfig, currentDrawer, flipDeck, lotMap, mode]);

	/** 3D 弧线侧翻划走当前陪跑卡，推进到下一张。 */
	const handleAdvanceSingleCard = (direction: -1 | 1 = -1) => {
		if (openedCards.length === 0) return;
		const nextIndex = cardCursor + 1;
		if (nextIndex >= openedCards.length) return;

		const leaving = openedCards[cardCursor];
		setZoomed(false);
		setExitingCard({ card: leaving, direction });
		if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
		exitTimerRef.current = window.setTimeout(() => {
			setExitingCard(null);
		}, 420);

		setCardCursor(nextIndex);
		if (soundEnabled) playCardSwipeSound();

		if (nextIndex === openedCards.length - 1) {
			if (pendingSingleRecord) {
				onRecordSingleWinner(pendingSingleRecord);
				setPendingSingleRecord(null);
			}
			scheduleSlabEncase(false);
		}
	};

	const handleCardDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
		if (Math.abs(info.offset.x) > 72 || Math.abs(info.velocity.x) > 360) {
			handleAdvanceSingleCard(info.offset.x >= 0 ? 1 : -1);
		}
	};

	const handlePrepareNextSinglePack = () => {
		clearPendingTimers();
		setOpenedCards([]);
		setCardCursor(0);
		setExitingCard(null);
		setPendingSingleRecord(null);
		setZoomed(false);
		setSlabEncased(false);
		setPackInstanceKey((k) => k + 1);
	};

	const handleHidePairingAndNext = () => {
		clearPendingTimers();
		setActivePairingCard(null);
		setZoomed(false);
		setSlabEncased(false);
		setPackInstanceKey((k) => k + 1);
		const nextPending = participants.find((p) => !pairingDoneIds.has(p.id));
		setSelectedDrawerId(nextPending?.id ?? null);
	};

	const handleCollectFlipAndNext = () => {
		clearPendingTimers();
		setActiveFlipCard(null);
		setZoomed(false);
		setSlabEncased(false);
		setPackInstanceKey((k) => k + 1);
		const nextPending = participants.find((p) => !flipDoneIds.has(p.id));
		setSelectedDrawerId(nextPending?.id ?? null);
	};

	const isSingleFinalRevealed = openedCards.length > 0 && cardCursor === openedCards.length - 1;
	const isPairingAllDone =
		mode === "pairing" && pairingRevealed.length >= participants.length && !activePairingCard;
	const isFlipAllDone =
		mode === "flip" && flipDoneIds.size >= participants.length && !activeFlipCard;

	const isViewingCard =
		(mode === "single" && openedCards.length > 0) ||
		(mode === "pairing" && activePairingCard !== null) ||
		(mode === "flip" && activeFlipCard !== null);

	const canToggleSlab =
		(mode === "single" && isSingleFinalRevealed) ||
		(mode === "pairing" && activePairingCard !== null) ||
		(mode === "flip" && activeFlipCard !== null);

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

	return (
		<div className="flex flex-col gap-5">
			{/* 互抽 / 翻牌模式顶部的成员进度条 */}
			{mode !== "single" ? (
				<div className="rounded-2xl border border-border/70 bg-card/60 p-4">
					<div className="mb-3 flex h-5 items-center justify-between gap-2">
						<span className="font-medium text-muted-foreground text-xs">
							{mode === "pairing"
								? "点击未拆包成员可切换当前抽签者"
								: "点击未拆包成员可切换当前翻牌者"}
						</span>
						<span className="font-mono text-muted-foreground text-xs tabular-nums">
							已拆 {doneIdsForTurnMode.size} / {participants.length}
						</span>
					</div>
					<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
						{participants.map((person) => {
							const done = doneIdsForTurnMode.has(person.id);
							const locked =
								done || activePairingCard !== null || activeFlipCard !== null;
							const isCurrent =
								!(isPairingAllDone || isFlipAllDone) &&
								selectedDrawerId === person.id;

							return (
								<button
									key={person.id}
									type="button"
									disabled={locked}
									onClick={() => setSelectedDrawerId(person.id)}
									className={cn(
										"flex h-10 items-center justify-between gap-2 rounded-xl border px-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
										isCurrent
											? "border-primary bg-primary/10 font-medium text-primary"
											: done
												? "border-border/50 bg-muted/50 text-muted-foreground"
												: "border-border/80 bg-background text-foreground hover:border-primary-hover hover:bg-accent/50",
										locked && "cursor-default",
									)}
								>
									<span className="truncate">{person.name}</span>
									<span className="flex size-4 shrink-0 items-center justify-center">
										{done ? (
											<Check {...iconProps(14, "text-success")} />
										) : isCurrent ? (
											<span className="size-2 rounded-full bg-primary" />
										) : null}
									</span>
								</button>
							);
						})}
					</div>

					{/* 翻牌模式下允许自由挑选要撕开的盲包编号 */}
					{mode === "flip" && !isFlipAllDone ? (
						<div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3">
							<span className="mr-1 text-muted-foreground text-xs">
								选择盲包编号:
							</span>
							{flipDeck.map((slot) => {
								const isUsed = slot.revealedById !== null;
								const isPicked = !isUsed && selectedSlotIndex === slot.slotIndex;
								return (
									<button
										key={slot.slotIndex}
										type="button"
										disabled={isUsed || activeFlipCard !== null}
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

			{/* 画廊级纯净 3D 拆卡剧场：无边框压迫感，锁定高度 h-140 零布局抖动，顶部允许撕条自然飞出不裁剪 */}
			<div className="v-pack-stage relative flex h-140 flex-col items-center justify-between overflow-x-clip overflow-y-visible rounded-2xl px-4 py-3">
				{/* 右上角悬浮轻量控制图标（放大、装壳、静音） */}
				<div className="z-30 flex h-8 w-full items-center justify-end gap-1">
					{canToggleSlab ? (
						<Button
							variant="ghost"
							size="sm"
							iconOnly
							aria-label={slabEncased ? "取出评级壳看裸卡" : "装入立体评级保护壳"}
							onClick={() => {
								setSlabEncased((prev) => {
									const next = !prev;
									if (next && soundEnabled) playSlabRevealSound();
									return next;
								});
							}}
						>
							<Shield {...iconProps(16, slabEncased ? "text-primary" : undefined)} />
						</Button>
					) : null}
					{isViewingCard ? (
						<Button
							variant="ghost"
							size="sm"
							iconOnly
							aria-label={zoomed ? "还原卡牌大小" : "放大细看全息视差"}
							onClick={() => setZoomed((prev) => !prev)}
						>
							{zoomed ? (
								<Minimize2 {...iconProps(16)} />
							) : (
								<Maximize2 {...iconProps(16)} />
							)}
						</Button>
					) : null}
					<Button
						variant="ghost"
						size="sm"
						iconOnly
						aria-label={soundEnabled ? "静音抽卡音效" : "开启抽卡音效"}
						onClick={() => setSoundEnabled((prev) => !prev)}
					>
						{soundEnabled ? (
							<Volume2 {...iconProps(16)} />
						) : (
							<VolumeX {...iconProps(16)} />
						)}
					</Button>
				</div>

				{/* 剧场正中 3D 展示焦点 */}
				<div className="relative flex flex-1 items-center justify-center">
					{mode === "single" && openedCards.length > 0 ? (
						isSingleFinalRevealed ? (
							<motion.div
								key={`final-${openedCards[cardCursor].id}-${slabEncased ? "slab" : "raw"}`}
								initial={{ opacity: 0.7, scale: 0.94, y: 12 }}
								animate={{ opacity: 1, scale: 1, y: 0 }}
								transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
								className="flex flex-col items-center"
								onDoubleClick={() => setZoomed((prev) => !prev)}
							>
								<ParallaxFoilCard
									{...openedCards[cardCursor]}
									graded={slabEncased}
									zoomed={zoomed}
									highlight
								/>
								<div className="v-stage-floor-shadow mt-5 h-4 w-56 rounded-full" />
							</motion.div>
						) : (
							<div className="relative flex h-112 w-74 items-center justify-center">
								{/* 底层厚实叠放卡堆（露出微微错开的彩虹厚边） */}
								{openedCards
									.slice(cardCursor + 1, cardCursor + 4)
									.reverse()
									.map((card, reverseIdx, arr) => {
										const depthIndex = arr.length - 1 - reverseIdx;
										const offset =
											STACK_OFFSETS[depthIndex] ?? STACK_OFFSETS[2];
										return (
											<div
												key={card.id}
												style={{
													transform: `translate3d(${offset.x}px, ${offset.y}px, ${-(depthIndex + 1) * 14}px) rotate(${offset.rot}deg) scale(${offset.scale})`,
												}}
												className="pointer-events-none absolute transition-transform duration-300 ease-out"
											>
												<ParallaxFoilCard {...card} interactive={false} />
											</div>
										);
									})}

								{/* 顶层可拖拽划走、双击放大的 3D 视差全息卡 */}
								<motion.div
									key={openedCards[cardCursor].id}
									drag="x"
									dragConstraints={{ left: 0, right: 0 }}
									dragElastic={0.9}
									onDragEnd={handleCardDragEnd}
									onDoubleClick={() => setZoomed((prev) => !prev)}
									initial={{ opacity: 0.85, scale: 0.96, y: 10 }}
									animate={{ opacity: 1, scale: 1, y: 0 }}
									transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
									className="relative z-10 cursor-grab active:cursor-grabbing"
								>
									<ParallaxFoilCard
										{...openedCards[cardCursor]}
										zoomed={zoomed}
									/>
								</motion.div>

								{/* 正在沿 3D 侧翻弧线飞离的上一张陪跑卡（复刻视频弧线甩卡！） */}
								<AnimatePresence>
									{exitingCard ? (
										<motion.div
											key={`exit-${exitingCard.card.id}`}
											initial={{
												x: 0,
												y: 0,
												rotateY: 0,
												rotateZ: 0,
												scale: 1,
												opacity: 1,
											}}
											animate={{
												x: exitingCard.direction * 280,
												y: -26,
												rotateY: exitingCard.direction * 38,
												rotateZ: exitingCard.direction * 11,
												scale: 0.84,
												opacity: 0,
											}}
											transition={{
												duration: 0.42,
												ease: [0.22, 1, 0.36, 1],
											}}
											className="pointer-events-none absolute z-30"
										>
											<ParallaxFoilCard
												{...exitingCard.card}
												interactive={false}
											/>
										</motion.div>
									) : null}
								</AnimatePresence>

								<div className="v-stage-floor-shadow pointer-events-none absolute -bottom-2 h-4 w-56 rounded-full" />
							</div>
						)
					) : mode === "pairing" && activePairingCard ? (
						<motion.div
							key={`${activePairingCard.id}-${slabEncased ? "slab" : "raw"}`}
							initial={{ opacity: 0.75, scale: 0.94, y: 14 }}
							animate={{ opacity: 1, scale: 1, y: 0 }}
							transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
							className="flex flex-col items-center"
							onDoubleClick={() => setZoomed((prev) => !prev)}
						>
							<ParallaxFoilCard
								{...activePairingCard}
								graded={slabEncased}
								zoomed={zoomed}
								highlight
							/>
							<div className="v-stage-floor-shadow mt-5 h-4 w-56 rounded-full" />
						</motion.div>
					) : mode === "flip" && activeFlipCard ? (
						<motion.div
							key={`${activeFlipCard.id}-${slabEncased ? "slab" : "raw"}`}
							initial={{ opacity: 0.75, scale: 0.94, y: 14 }}
							animate={{ opacity: 1, scale: 1, y: 0 }}
							transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
							className="flex flex-col items-center"
							onDoubleClick={() => setZoomed((prev) => !prev)}
						>
							<ParallaxFoilCard
								{...activeFlipCard}
								graded={slabEncased}
								zoomed={zoomed}
							/>
							<div className="v-stage-floor-shadow mt-5 h-4 w-56 rounded-full" />
						</motion.div>
					) : isPairingAllDone ||
						isFlipAllDone ||
						(mode === "single" && singleEligible.length === 0) ? (
						<div className="flex max-w-sm flex-col items-center gap-4 text-center">
							<div className="flex size-14 items-center justify-center rounded-2xl border border-border bg-muted/50 text-primary">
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
							initial={{ opacity: 0, y: 12, scale: 0.96 }}
							animate={{ opacity: 1, y: 0, scale: 1 }}
							transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
						>
							<BoosterPack
								sublabel={packSublabel}
								coverImageUrl={coverImageUrl}
								peekImageUrl={peekImageUrl}
								disabled={
									(mode === "single" && singleEligible.length === 0) ||
									(mode === "pairing" && !currentDrawer) ||
									(mode === "flip" &&
										(!currentDrawer || selectedSlotIndex === null))
								}
								onRipStart={() => {
									if (soundEnabled) playPackRipSound();
								}}
								onRipped={handlePackRipped}
							/>
						</motion.div>
					)}
				</div>

				{/* 剧场底部固定高度操作槽（h-11），零上下跳动 */}
				<div className="z-30 flex h-11 w-full items-center justify-center">
					{mode === "single" && openedCards.length > 0 ? (
						isSingleFinalRevealed ? (
							<Button
								variant="primary"
								size="md"
								className="w-48 rounded-full"
								disabled={singleEligible.length === 0}
								leftIcon={<Sparkles {...iconProps(16)} />}
								onClick={handlePrepareNextSinglePack}
							>
								再拆一包
							</Button>
						) : (
							<Button
								variant="secondary"
								size="md"
								className="w-60 rounded-full"
								leftIcon={<Layers {...iconProps(16)} />}
								onClick={() => handleAdvanceSingleCard(-1)}
							>
								划走或点此翻下一张（剩 {openedCards.length - 1 - cardCursor} 张）
							</Button>
						)
					) : mode === "pairing" && activePairingCard ? (
						<Button
							variant="primary"
							size="md"
							className="w-56 rounded-full"
							leftIcon={<EyeOff {...iconProps(16)} />}
							onClick={handleHidePairingAndNext}
						>
							{pairingRevealed.length >= participants.length
								? "收起并完成本轮"
								: "我记住了，换下一位"}
						</Button>
					) : mode === "flip" && activeFlipCard ? (
						<Button
							variant="primary"
							size="md"
							className="w-52 rounded-full"
							leftIcon={<Check {...iconProps(16)} />}
							onClick={handleCollectFlipAndNext}
						>
							{flipDoneIds.size >= participants.length
								? "收入卡册并完成"
								: "收入卡册，换下一位"}
						</Button>
					) : (
						<p className="text-muted-foreground text-xs">
							{isPairingAllDone || isFlipAllDone
								? "本轮卡包已全部拆封"
								: "向右滑动顶部粉红封条撕开铝箔包，或轻点封条拆封"}
						</p>
					)}
				</div>
			</div>

			{/* 底部独立记录区 / 卡册区：位于剧场下方，展开或新增时不推挤剧场 */}
			{mode === "single" ? (
				<div className="min-h-24 rounded-2xl border border-border/70 bg-card/60 p-4">
					<div className="mb-3 flex h-7 items-center justify-between gap-2">
						<div className="flex items-center gap-2">
							<span className="font-medium text-muted-foreground text-xs">
								拆包记录
							</span>
							<span className="font-mono text-muted-foreground text-xs tabular-nums">
								共 {singleHistory.length} 轮
							</span>
						</div>
						<Button
							variant="ghost"
							size="sm"
							disabled={singleHistory.length === 0}
							leftIcon={<RotateCcw {...iconProps(14)} />}
							onClick={onReset}
						>
							清空记录
						</Button>
					</div>
					{singleHistory.length === 0 ? (
						<p className="text-muted-foreground text-xs">暂无拆包记录</p>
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
				<div className="rounded-2xl border border-border/70 bg-card/70 p-4">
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
				<div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card/60 p-4">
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
					) : (
						<p className="text-muted-foreground text-xs">拆开盲包后会收集到这里</p>
					)}

					{showLotPool ? (
						<div className="flex flex-wrap gap-2 border-t border-border/60 pt-3">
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
