import { Badge, Button, iconProps, Tag } from "@violet/ui";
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
	Volume2,
	VolumeX,
} from "lucide-react";
import { motion, type PanInfo } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { playCardSwipeSound, playPackRipSound, playSlabRevealSound } from "../lib/pack-sound";
import { buildSinglePackCards, resolveSingleDrawWinner } from "../model/engine";
import type {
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
	artworkSeed: number;
	highlight: boolean;
	gradeCaption: string;
}

/**
 * 潮玩拆卡包主舞台：固定高度 3D 剧场承载「铝箔撕包 → 视差卡堆逐张划开 → 收藏级评级壳揭晓」，
 * 完整支持抽选 1 人、互抽配对、轮流翻牌三种模式与必中规则。
 */
export function PackDrawStage({
	mode,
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
	const [pendingSingleRecord, setPendingSingleRecord] = useState<SingleDrawRecord | null>(null);

	// 互抽配对与翻牌状态
	const [selectedDrawerId, setSelectedDrawerId] = useState<string | null>(
		participants[0]?.id ?? null,
	);
	const [selectedSlotIndex, setSelectedSlotIndex] = useState<number | null>(null);
	const [activePairingCard, setActivePairingCard] = useState<PackCardItem | null>(null);
	const [activeFlipCard, setActiveFlipCard] = useState<PackCardItem | null>(null);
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

	// 切换模式或人数时彻底清空卡包内部临时态
	const structureKey = `${mode}:${participants.length}`;
	useEffect(() => {
		if (!structureKey) return;
		setOpenedCards([]);
		setCardCursor(0);
		setPendingSingleRecord(null);
		setActivePairingCard(null);
		setActiveFlipCard(null);
		setShowPairingSummary(false);
		setPackInstanceKey((k) => k + 1);
	}, [structureKey]);

	useEffect(() => {
		if (mode === "single" && singleHistory.length === 0) {
			setOpenedCards([]);
			setCardCursor(0);
			setPendingSingleRecord(null);
			setPackInstanceKey((k) => k + 1);
		}
	}, [mode, singleHistory.length]);

	useEffect(() => {
		if (mode === "pairing" && pairingRevealed.length === 0) {
			setActivePairingCard(null);
			setShowPairingSummary(false);
			setPackInstanceKey((k) => k + 1);
		}
	}, [mode, pairingRevealed.length]);

	useEffect(() => {
		if (mode === "flip" && flipDoneIds.size === 0) {
			setActiveFlipCard(null);
			setPackInstanceKey((k) => k + 1);
		}
	}, [mode, flipDoneIds.size]);

	// 自动定位当前待抽成员（互抽 / 翻牌）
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

	// 翻牌模式自动默认选中一个未拆卡包编号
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

	// —— 撕开卡包处理 ——
	const handlePackRipped = () => {
		if (soundEnabled) playPackRipSound();

		if (mode === "single") {
			if (singleEligible.length === 0) return;
			const nextRound = singleHistory.length + 1;
			const winnerId = resolveSingleDrawWinner(
				singleEligible.map((p) => p.id),
				nextRound,
				rig,
			);
			const packMembers = buildSinglePackCards(singleEligible, winnerId, 4);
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
					subtitle: isFinal ? `第 ${nextRound} 轮抽中` : "划走继续翻看下一张",
					serial: String(memberNum).padStart(2, "0"),
					artworkSeed: memberNum - 1,
					highlight: isFinal,
					gradeCaption: `ROUND #${String(nextRound).padStart(2, "0")}`,
				};
			});

			setOpenedCards(cards);
			setCardCursor(0);
			if (cards.length === 1) {
				if (soundEnabled) playSlabRevealSound();
				onRecordSingleWinner(record);
				setPendingSingleRecord(null);
			} else {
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
			if (soundEnabled) playSlabRevealSound();

			setActivePairingCard({
				id: `pair-${currentDrawer.id}-${targetMeta.person.id}`,
				title: targetMeta.person.name,
				badge: "PAIRING · SSR",
				subtitle: `${currentDrawer.name} 抽到了`,
				serial: String(targetMeta.index + 1).padStart(2, "0"),
				artworkSeed: targetMeta.index,
				highlight: true,
				gradeCaption: `DRAW #${String(order).padStart(2, "0")}`,
			});
			return;
		}

		if (mode === "flip") {
			if (!currentDrawer || selectedSlotIndex === null) return;
			const slot = flipDeck[selectedSlotIndex];
			if (!slot || slot.revealedById !== null) return;

			// 先基于引擎规则预判当前成员实际拿到的签文（与 onFlipCard 同逻辑）
			const isRiggedHit =
				rig.enabled &&
				currentDrawer.id === rig.flipPersonId &&
				flipDeck.some((s) => s.lotId === rig.flipLotId && s.revealedById === null);
			const expectedLotId = isRiggedHit ? rig.flipLotId : slot.lotId;

			onFlipCard(selectedSlotIndex, currentDrawer.id);

			// 若不是目标人且碰巧点到目标签，等 state 更新由实际 deck 同步即可；这里用安全回退显示
			const fallbackLot =
				lotMap.get(expectedLotId) ??
				lotMap.get(lots.find((l) => l.id !== rig.flipLotId)?.id ?? lots[0].id);
			if (soundEnabled) playSlabRevealSound();

			setActiveFlipCard({
				id: `flip-${selectedSlotIndex}-${currentDrawer.id}`,
				title: fallbackLot?.lot.label ?? "—",
				badge: fallbackLot?.lot.accent ? "FOCUS · SSR" : "SIGN · FOIL",
				subtitle: `${currentDrawer.name} 拆开 #${String(selectedSlotIndex + 1).padStart(2, "0")} 号盲包`,
				serial: String(selectedSlotIndex + 1).padStart(2, "0"),
				artworkSeed: selectedSlotIndex,
				highlight: Boolean(fallbackLot?.lot.accent),
				gradeCaption: `PACK #${String(selectedSlotIndex + 1).padStart(2, "0")}`,
			});
		}
	};

	// 翻牌模式：当 flipDeck 更新后，将 activeFlipCard 的签文内容精确对齐到真实结果（防非目标人命中保护互换时的展示偏差）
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
							highlight: actualLot.lot.accent,
						}
					: null,
			);
		}
	}, [activeFlipCard, currentDrawer, flipDeck, lotMap, mode]);

	// 划走单人卡堆中的陪跑卡，推进到下一张；到达最后一张压轴卡时触发入壳与记录写入
	const handleAdvanceSingleCard = () => {
		if (openedCards.length === 0) return;
		const nextIndex = cardCursor + 1;
		if (nextIndex >= openedCards.length) return;

		setCardCursor(nextIndex);
		if (nextIndex === openedCards.length - 1) {
			if (soundEnabled) playSlabRevealSound();
			if (pendingSingleRecord) {
				onRecordSingleWinner(pendingSingleRecord);
				setPendingSingleRecord(null);
			}
		} else if (soundEnabled) {
			playCardSwipeSound();
		}
	};

	const handleCardDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
		if (Math.abs(info.offset.x) > 85 || Math.abs(info.velocity.x) > 420) {
			handleAdvanceSingleCard();
		}
	};

	const handlePrepareNextSinglePack = () => {
		setOpenedCards([]);
		setCardCursor(0);
		setPendingSingleRecord(null);
		setPackInstanceKey((k) => k + 1);
	};

	const handleHidePairingAndNext = () => {
		setActivePairingCard(null);
		setPackInstanceKey((k) => k + 1);
		const nextPending = participants.find((p) => !pairingDoneIds.has(p.id));
		setSelectedDrawerId(nextPending?.id ?? null);
	};

	const handleCollectFlipAndNext = () => {
		setActiveFlipCard(null);
		setPackInstanceKey((k) => k + 1);
		const nextPending = participants.find((p) => !flipDoneIds.has(p.id));
		setSelectedDrawerId(nextPending?.id ?? null);
	};

	const isSingleFinalRevealed = openedCards.length > 0 && cardCursor === openedCards.length - 1;
	const isPairingAllDone =
		mode === "pairing" && pairingRevealed.length >= participants.length && !activePairingCard;
	const isFlipAllDone =
		mode === "flip" && flipDoneIds.size >= participants.length && !activeFlipCard;

	const packCoverProps = useMemo(() => {
		if (mode === "single") {
			return {
				label: "LUCKY DRAW",
				sublabel: `第 ${singleHistory.length + 1} 轮 · 候选 ${singleEligible.length} 人`,
				serialText: String(singleHistory.length + 1).padStart(2, "0"),
				disabled: singleEligible.length === 0,
			};
		}
		if (mode === "pairing") {
			return {
				label: "SECRET PAIR",
				sublabel: currentDrawer ? `专属盲包 · ${currentDrawer.name}` : "已全部拆封",
				serialText: String(pairingRevealed.length + 1).padStart(2, "0"),
				disabled: !currentDrawer,
			};
		}
		return {
			label: `SIGN PACK #${String((selectedSlotIndex ?? 0) + 1).padStart(2, "0")}`,
			sublabel: currentDrawer ? `请 ${currentDrawer.name} 撕开` : "已全部拆封",
			serialText: String((selectedSlotIndex ?? 0) + 1).padStart(2, "0"),
			disabled: !currentDrawer || selectedSlotIndex === null,
		};
	}, [
		currentDrawer,
		mode,
		pairingRevealed.length,
		selectedSlotIndex,
		singleEligible.length,
		singleHistory.length,
	]);

	return (
		<div className="flex flex-col gap-6">
			{/* 互抽 / 翻牌模式顶部的成员进度条 */}
			{mode !== "single" ? (
				<div className="rounded-2xl border border-border/80 bg-card/70 p-4">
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

			{/* 固定高度 3D 拆卡剧场：待撕 / 卡堆划动 / 评级盒展示全程零布局抖动 */}
			<div className="v-pack-stage relative flex h-136 flex-col items-center justify-between overflow-hidden rounded-2xl border border-border/80 bg-card/75 px-4 py-5 shadow-soft sm:px-6">
				{/* 剧场顶栏：状态提示 + 静音开关 */}
				<div className="flex h-8 w-full items-center justify-between gap-2">
					<div className="flex items-center gap-2">
						<Badge tone="accent">
							{mode === "single"
								? `候选 ${singleEligible.length}/${participants.length}`
								: mode === "pairing"
									? `互抽 ${pairingRevealed.length}/${participants.length}`
									: `盲包 ${flipDoneIds.size}/${participants.length}`}
						</Badge>
						<span className="hidden text-muted-foreground text-xs sm:inline">
							移动指针可体验 3D 视差全息反光
						</span>
					</div>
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

				{/* 剧场中央展示区（固定垂直居中） */}
				<div className="flex flex-1 items-center justify-center">
					{mode === "single" && openedCards.length > 0 ? (
						isSingleFinalRevealed ? (
							<motion.div
								key={`slab-${openedCards[cardCursor].id}`}
								initial={{ opacity: 0, scale: 0.9, y: 24 }}
								animate={{ opacity: 1, scale: 1, y: 0 }}
								transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
								className="flex flex-col items-center"
							>
								<ParallaxFoilCard {...openedCards[cardCursor]} graded highlight />
								<div className="v-stage-floor-shadow mt-3 h-4 w-56 rounded-full" />
							</motion.div>
						) : (
							<div className="relative flex h-104 w-74 items-center justify-center">
								{/* 底层堆叠露边卡，营造实体卡堆厚度 */}
								{openedCards
									.slice(cardCursor + 1, cardCursor + 3)
									.reverse()
									.map((card, reverseIdx, arr) => {
										const depth = arr.length - reverseIdx;
										return (
											<div
												key={card.id}
												style={{
													transform: `translateX(${depth * 8}px) translateY(${depth * 5}px) rotate(${depth * 2.2}deg) scale(${1 - depth * 0.035})`,
												}}
												className="pointer-events-none absolute opacity-80 transition-transform duration-200"
											>
												<ParallaxFoilCard {...card} interactive={false} />
											</div>
										);
									})}

								{/* 顶层可拖拽划走或点击翻阅的 3D 视差卡 */}
								<motion.div
									key={openedCards[cardCursor].id}
									drag="x"
									dragConstraints={{ left: 0, right: 0 }}
									dragElastic={0.85}
									onDragEnd={handleCardDragEnd}
									initial={{ opacity: 0, y: 28, scale: 0.94 }}
									animate={{ opacity: 1, y: 0, scale: 1 }}
									transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
									className="relative z-10 cursor-grab active:cursor-grabbing"
								>
									<ParallaxFoilCard {...openedCards[cardCursor]} />
								</motion.div>
							</div>
						)
					) : mode === "pairing" && activePairingCard ? (
						<motion.div
							key={activePairingCard.id}
							initial={{ opacity: 0, scale: 0.9, y: 24 }}
							animate={{ opacity: 1, scale: 1, y: 0 }}
							transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
							className="flex flex-col items-center"
						>
							<ParallaxFoilCard {...activePairingCard} graded highlight />
							<div className="v-stage-floor-shadow mt-3 h-4 w-56 rounded-full" />
						</motion.div>
					) : mode === "flip" && activeFlipCard ? (
						<motion.div
							key={activeFlipCard.id}
							initial={{ opacity: 0, scale: 0.9, y: 24 }}
							animate={{ opacity: 1, scale: 1, y: 0 }}
							transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
							className="flex flex-col items-center"
						>
							<ParallaxFoilCard
								{...activeFlipCard}
								graded={activeFlipCard.highlight}
							/>
							<div className="v-stage-floor-shadow mt-3 h-4 w-56 rounded-full" />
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
									可点击下方按钮开启新一轮拆包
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
							transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
						>
							<BoosterPack {...packCoverProps} onRipped={handlePackRipped} />
						</motion.div>
					)}
				</div>

				{/* 剧场底部固定操作槽（固定高度 h-11，状态切换零位移） */}
				<div className="flex h-11 w-full items-center justify-center">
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
								className="w-56 rounded-full"
								leftIcon={<Layers {...iconProps(16)} />}
								onClick={handleAdvanceSingleCard}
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
								? "本轮全部卡包已拆封完毕"
								: "向右滑动顶部封条撕开卡包，或直接点击封条快速拆封"}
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
