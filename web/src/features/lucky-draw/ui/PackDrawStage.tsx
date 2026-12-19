import { Button, iconProps, Tag } from "@violet/ui";
import { cn } from "cn";
import {
	ArrowRight,
	Check,
	ChevronDown,
	ChevronUp,
	Eye,
	EyeOff,
	RotateCcw,
	Sparkles,
} from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { resolveCardImageUrl, resolvePackCoverUrl } from "../lib/card-scenes";
import { playCardSwipeSound, playPackRipSound, playSlabRevealSound } from "../lib/pack-sound";
import { resolveSingleDrawWinner, shuffle } from "../model/engine";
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
	soundEnabled: boolean;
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

interface AutoShuffleRingProps {
	/** 轨道上的卡面列表，下标 0 永远是本轮最终中签卡（轮播总步数为长度整数倍，精准停在 0 号位）。 */
	cards: readonly PackCardItem[];
	soundEnabled: boolean;
	onComplete: () => void;
}

/**
 * 120fps 物理 3D 椭圆轨道自动洗牌引擎（零 React 重渲染、零边界裁剪）：
 * 卡牌沿真实 3D 椭圆环面由快到慢丝滑穿梭，绕向后方自然融入纵深淡出，最后精准定格在 0 号中签卡。
 */
function AutoShuffleRing({ cards, soundEnabled, onComplete }: AutoShuffleRingProps) {
	const itemRefs = useRef<(HTMLDivElement | null)[]>([]);
	const onCompleteRef = useRef(onComplete);
	onCompleteRef.current = onComplete;
	const soundRef = useRef(soundEnabled);
	soundRef.current = soundEnabled;

	useEffect(() => {
		const count = cards.length;
		if (count <= 1) {
			onCompleteRef.current();
			return;
		}

		// 总旋转圈数：至少经过 10~14 张卡片节奏，确保悬念充足又不拖沓；终点精确落在整数倍 count（即 0 号中签卡）
		const laps = count <= 3 ? 4 : count <= 5 ? 3 : 2;
		const totalAdvance = laps * count;
		const shuffleDuration = 2250;
		const settleDuration = 280;
		const totalDuration = shuffleDuration + settleDuration;
		let startTime: number | null = null;
		let lastTickSlot = -1;
		let rafId = 0;

		const tick = (now: number) => {
			if (startTime === null) startTime = now;
			const elapsed = Math.max(0, now - startTime);
			const p = Math.min(1, elapsed / shuffleDuration);
			// 五次缓出：起速干脆、中段酣畅、末段极其优雅缓慢刹停
			const eased = 1 - (1 - p) ** 5;
			const phase = eased * totalAdvance;

			const tickSlot = Math.floor(phase + 0.5);
			if (tickSlot !== lastTickSlot && tickSlot > 0 && p < 0.995) {
				lastTickSlot = tickSlot;
				if (soundRef.current) playCardSwipeSound();
			}

			// 停稳后的收拢进度（将两侧陪跑卡平滑收回后方淡出，只留正中中签卡）
			const settleP =
				elapsed > shuffleDuration
					? Math.min(1, (elapsed - shuffleDuration) / settleDuration)
					: 0;
			const settleEase = 1 - (1 - settleP) ** 3;

			// 响应式大画幅水平半径：桌面端舒展至 310px，移动端 155px，绝不越界裁切
			const viewportW = typeof window !== "undefined" ? window.innerWidth : 1200;
			const spreadX =
				Math.min(320, Math.max(150, viewportW * 0.25)) * (1 - settleEase * 0.65);
			const depthZ = 210;

			for (let i = 0; i < count; i++) {
				const el = itemRefs.current[i];
				if (!el) continue;

				const rawDelta = (i - phase) % count;
				const normalizedDelta =
					rawDelta > count / 2
						? rawDelta - count
						: rawDelta < -count / 2
							? rawDelta + count
							: rawDelta;
				const theta = (normalizedDelta / count) * Math.PI * 2;
				const cosT = Math.cos(theta);
				const sinT = Math.sin(theta);

				const x = sinT * spreadX;
				const z = (cosT - 1) * depthZ;
				const rotY = -sinT * 28;
				const scale = 0.74 + 0.26 * ((cosT + 1) * 0.5);

				// 前半圆清晰可见，绕到后半圆平滑淡入暗处；收拢阶段仅保留 0 号中签卡
				const frontFactor = Math.max(0, Math.min(1, (cosT + 0.35) / 0.72));
				const opacity =
					i === 0 ? Math.max(frontFactor, settleEase) : frontFactor * (1 - settleEase);
				const zIndex = Math.round(100 + cosT * 50) + (i === 0 && settleP > 0 ? 60 : 0);

				el.style.transform = `translate3d(${x.toFixed(2)}px, 0px, ${z.toFixed(2)}px) rotateY(${rotY.toFixed(2)}deg) scale(${scale.toFixed(4)})`;
				el.style.opacity = opacity.toFixed(3);
				el.style.zIndex = String(zIndex);
			}

			if (elapsed < totalDuration) {
				rafId = window.requestAnimationFrame(tick);
			} else {
				onCompleteRef.current();
			}
		};

		rafId = window.requestAnimationFrame(tick);
		return () => window.cancelAnimationFrame(rafId);
	}, [cards]);

	return (
		<div className="relative flex h-112 w-full items-center justify-center">
			{cards.map((card, index) => (
				<div
					key={card.id}
					ref={(node) => {
						itemRefs.current[index] = node;
					}}
					className="pointer-events-none absolute will-change-transform"
				>
					<ParallaxFoilCard {...card} interactive={false} />
				</div>
			))}
			<div className="v-stage-floor-shadow pointer-events-none absolute -bottom-2 h-4 w-72 rounded-full" />
		</div>
	);
}

/**
 * 画廊级大空间 3D 拆卡包主舞台：
 * - 无左右裁剪墙，充分释放桌面与移动端空间；
 * - 一键点击「开始抽签」或手撕盲包均可自动演绎：物理撕开铝箔包 → 120fps 3D 椭圆轨道自动洗牌减速 → 立体亚克力评级壳定格；
 * - 揭晓后的卡牌支持 WebGL2 实时深度视差、动态星尘粒子与 360° 拖拽/点击双面翻转。
 */
export function PackDrawStage({
	mode,
	artworkPack,
	packCoverUrl,
	customArtworks,
	soundEnabled,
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
	const [packInstanceKey, setPackInstanceKey] = useState(0);
	const [autoRipSignal, setAutoRipSignal] = useState(0);
	const [isRipping, setIsRipping] = useState(false);

	// 自动洗牌轮播队列（为空表示未在洗牌）
	const [shuffleCards, setShuffleCards] = useState<PackCardItem[] | null>(null);
	const [pendingReveal, setPendingReveal] = useState<{
		mode: DrawMode;
		card: PackCardItem;
		singleRecord?: SingleDrawRecord;
		pairing?: { fromId: string; toId: string };
	} | null>(null);

	// 最终揭晓展示卡（单人 / 互抽 / 翻牌共用统一舞台，绝不抖动）
	const [revealedCard, setRevealedCard] = useState<PackCardItem | null>(null);

	// 互抽配对与翻牌的当前抽签者与编号选择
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
		}),
		[artworkPack, customArtworks, packCoverUrl],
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
		setIsRipping(false);
		setShuffleCards(null);
		setPendingReveal(null);
		setRevealedCard(null);
		setShowPairingSummary(false);
		setAutoRipSignal(0);
		setPackInstanceKey((k) => k + 1);
	}, []);

	// 切换模式或人数时重置舞台
	const structureKey = `${mode}:${participants.length}`;
	useEffect(() => {
		if (!structureKey) return;
		resetStageLocal();
	}, [resetStageLocal, structureKey]);

	useEffect(() => {
		if (mode === "single" && singleHistory.length === 0 && !shuffleCards) {
			setRevealedCard(null);
			setIsRipping(false);
			setAutoRipSignal(0);
			setPackInstanceKey((k) => k + 1);
		}
	}, [mode, shuffleCards, singleHistory.length]);

	useEffect(() => {
		if (mode === "pairing" && pairingRevealed.length === 0 && !shuffleCards) {
			setRevealedCard(null);
			setShowPairingSummary(false);
			setIsRipping(false);
			setAutoRipSignal(0);
			setPackInstanceKey((k) => k + 1);
		}
	}, [mode, pairingRevealed.length, shuffleCards]);

	useEffect(() => {
		if (mode === "flip" && flipDoneIds.size === 0 && !shuffleCards) {
			setRevealedCard(null);
			setIsRipping(false);
			setAutoRipSignal(0);
			setPackInstanceKey((k) => k + 1);
		}
	}, [flipDoneIds.size, mode, shuffleCards]);

	const doneIdsForTurnMode = mode === "pairing" ? pairingDoneIds : flipDoneIds;
	const firstPendingMember = useMemo(
		() => participants.find((p) => !doneIdsForTurnMode.has(p.id)) ?? null,
		[doneIdsForTurnMode, participants],
	);

	useEffect(() => {
		if (mode === "single" || revealedCard || shuffleCards || isRipping) return;
		if (!selectedDrawerId || doneIdsForTurnMode.has(selectedDrawerId)) {
			setSelectedDrawerId(firstPendingMember?.id ?? null);
		}
	}, [
		doneIdsForTurnMode,
		firstPendingMember,
		isRipping,
		mode,
		revealedCard,
		selectedDrawerId,
		shuffleCards,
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

	const peekImageUrl = useMemo(() => {
		if (mode === "flip" && selectedSlotIndex !== null) {
			return resolveCardImageUrl(selectedSlotIndex, artConfig);
		}
		if (mode === "pairing" && currentDrawer) {
			const idx = participantMap.get(currentDrawer.id)?.index ?? 0;
			return resolveCardImageUrl(idx + 1, artConfig);
		}
		return resolveCardImageUrl(singleHistory.length, artConfig);
	}, [artConfig, currentDrawer, mode, participantMap, selectedSlotIndex, singleHistory.length]);

	/** 构造单人或互抽模式的 3D 椭圆洗牌卡池（0 号位严格为中签卡）。 */
	const buildRingDeck = (
		winner: Participant,
		pool: readonly Participant[],
		subtitleForWinner: string,
		badgeForWinner: string,
		gradeCaption: string,
	): PackCardItem[] => {
		const winnerMeta = participantMap.get(winner.id);
		const winnerNum = (winnerMeta?.index ?? 0) + 1;
		const winnerCard: PackCardItem = {
			id: `win-${winner.id}-${Date.now()}`,
			title: winner.name,
			badge: badgeForWinner,
			subtitle: subtitleForWinner,
			serial: String(winnerNum).padStart(2, "0"),
			imageUrl: resolveCardImageUrl(winnerNum - 1, artConfig, winner.cardImageUrl),
			highlight: true,
			gradeCaption,
		};

		const others = shuffle(pool.filter((p) => p.id !== winner.id)).slice(0, 5);
		const decoyCards: PackCardItem[] = others.map((member, idx) => {
			const meta = participantMap.get(member.id);
			const memberNum = (meta?.index ?? idx) + 1;
			return {
				id: `ring-${member.id}-${idx}`,
				title: member.name,
				badge: "CANDIDATE",
				subtitle: "正在抽取中",
				serial: String(memberNum).padStart(2, "0"),
				imageUrl: resolveCardImageUrl(memberNum - 1, artConfig, member.cardImageUrl),
				highlight: false,
				gradeCaption,
			};
		});

		return [winnerCard, ...decoyCards];
	};

	/** 铝箔盲包完全撕开后触发：自动启动 120fps 3D 椭圆轨道洗牌演出（或翻牌即时揭晓）。 */
	const handlePackRipped = () => {
		setIsRipping(false);

		if (mode === "single") {
			if (singleEligible.length === 0) return;
			const nextRound = singleHistory.length + 1;
			const winnerId = resolveSingleDrawWinner(
				singleEligible.map((p) => p.id),
				nextRound,
				rig,
			);
			const winner = singleEligible.find((p) => p.id === winnerId);
			if (!winner) return;

			const record: SingleDrawRecord = {
				round: nextRound,
				winnerId: winner.id,
				winnerName: winner.name,
				timestamp: Date.now(),
			};

			const deck = buildRingDeck(
				winner,
				singleEligible.length >= 2 ? singleEligible : participants,
				`第 ${nextRound} 轮抽中`,
				"SELECTED · SSR",
				`#${String(nextRound).padStart(2, "0")}`,
			);

			if (deck.length <= 1) {
				setRevealedCard(deck[0]);
				onRecordSingleWinner(record);
				if (soundEnabled) playSlabRevealSound();
			} else {
				setPendingReveal({ mode: "single", card: deck[0], singleRecord: record });
				setShuffleCards(deck);
			}
			return;
		}

		if (mode === "pairing") {
			if (!currentDrawer || pairingDoneIds.has(currentDrawer.id)) return;
			const targetId = pairingPlan[currentDrawer.id];
			const target = targetId ? participantMap.get(targetId)?.person : undefined;
			if (!target) return;

			const order = pairingRevealed.length + 1;
			const poolExcludingSelf = participants.filter((p) => p.id !== currentDrawer.id);
			const deck = buildRingDeck(
				target,
				poolExcludingSelf,
				`${currentDrawer.name} 抽到了`,
				"PAIRING · SSR",
				`#${String(order).padStart(2, "0")}`,
			);

			if (deck.length <= 1) {
				setRevealedCard(deck[0]);
				onRevealPairing(currentDrawer.id, target.id);
				if (soundEnabled) playSlabRevealSound();
			} else {
				setPendingReveal({
					mode: "pairing",
					card: deck[0],
					pairing: { fromId: currentDrawer.id, toId: target.id },
				});
				setShuffleCards(deck);
			}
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

			setRevealedCard({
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
			if (soundEnabled) playSlabRevealSound();
		}
	};

	/** 3D 椭圆洗牌减速定格完成：锁定结果卡并装入立体亚克力评级壳。 */
	const handleShuffleComplete = useCallback(() => {
		setShuffleCards(null);
		if (!pendingReveal) return;
		setRevealedCard(pendingReveal.card);
		if (pendingReveal.singleRecord) {
			onRecordSingleWinner(pendingReveal.singleRecord);
		}
		if (pendingReveal.pairing) {
			onRevealPairing(pendingReveal.pairing.fromId, pendingReveal.pairing.toId);
		}
		setPendingReveal(null);
		if (soundEnabled) playSlabRevealSound();
	}, [onRecordSingleWinner, onRevealPairing, pendingReveal, soundEnabled]);

	// 翻牌模式对齐真实 deck 结果（防止非目标人命中保护性互换时的展示偏差）
	useEffect(() => {
		if (mode !== "flip" || !revealedCard || !currentDrawer) return;
		const actualSlot = flipDeck.find((s) => s.revealedById === currentDrawer.id);
		if (!actualSlot) return;
		const actualLot = lotMap.get(actualSlot.lotId);
		if (!actualLot) return;
		if (revealedCard.title !== actualLot.lot.label) {
			setRevealedCard((prev) =>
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
	}, [artConfig, currentDrawer, flipDeck, lotMap, mode, revealedCard]);

	const handleTriggerAutoDraw = () => {
		if (isRipping || shuffleCards || revealedCard) return;
		setIsRipping(true);
		setAutoRipSignal((s) => s + 1);
	};

	const handleNextPack = () => {
		setRevealedCard(null);
		setIsRipping(false);
		setAutoRipSignal(0);
		setPackInstanceKey((k) => k + 1);
		if (mode === "pairing") {
			const nextPending = participants.find((p) => !pairingDoneIds.has(p.id));
			setSelectedDrawerId(nextPending?.id ?? null);
		} else if (mode === "flip") {
			const nextPending = participants.find((p) => !flipDoneIds.has(p.id));
			setSelectedDrawerId(nextPending?.id ?? null);
		}
	};

	const isPairingAllDone =
		mode === "pairing" &&
		pairingRevealed.length >= participants.length &&
		!revealedCard &&
		!shuffleCards;
	const isFlipAllDone =
		mode === "flip" && flipDoneIds.size >= participants.length && !revealedCard;
	const isSingleExhausted =
		mode === "single" && singleEligible.length === 0 && !revealedCard && !shuffleCards;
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

	return (
		<div className="flex flex-col gap-6">
			{/* 互抽 / 翻牌模式顶部的成员进度栏 */}
			{mode !== "single" ? (
				<div className="mx-auto w-full max-w-4xl rounded-2xl border border-border/70 bg-card/65 p-4">
					<div className="mb-3 flex h-5 items-center justify-between gap-2">
						<span className="font-medium text-muted-foreground text-xs">
							{mode === "pairing"
								? "点击未抽签成员可切换当前抽签者"
								: "点击未翻牌成员可切换当前翻牌者"}
						</span>
						<span className="font-mono text-muted-foreground text-xs tabular-nums">
							已拆 {doneIdsForTurnMode.size} / {participants.length}
						</span>
					</div>
					<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
						{participants.map((person) => {
							const done = doneIdsForTurnMode.has(person.id);
							const locked =
								done || revealedCard !== null || shuffleCards !== null || isRipping;
							const isCurrent = !isAllDone && selectedDrawerId === person.id;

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
										disabled={isUsed || revealedCard !== null || isRipping}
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

			{/* 全幅无裁剪 3D 拆卡剧场：释放完整宽度空间，锁定固定高度实现零布局抖动 */}
			<div className="v-pack-stage relative flex h-148 flex-col items-center justify-between overflow-visible sm:h-160">
				{/* 中央大画幅 3D 展示区 */}
				<div className="relative flex w-full flex-1 items-center justify-center overflow-visible">
					{shuffleCards ? (
						<AutoShuffleRing
							cards={shuffleCards}
							soundEnabled={soundEnabled}
							onComplete={handleShuffleComplete}
						/>
					) : revealedCard ? (
						<motion.div
							key={revealedCard.id}
							initial={{ opacity: 0.72, scale: 0.94, y: 12 }}
							animate={{ opacity: 1, scale: 1, y: 0 }}
							transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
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
							initial={{ opacity: 0, y: 10, scale: 0.96 }}
							animate={{ opacity: 1, y: 0, scale: 1 }}
							transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
						>
							<BoosterPack
								sublabel={packSublabel}
								coverImageUrl={coverImageUrl}
								peekImageUrl={peekImageUrl}
								autoRipSignal={autoRipSignal}
								disabled={packDisabled}
								onRipStart={() => {
									setIsRipping(true);
									if (soundEnabled) playPackRipSound();
								}}
								onRipped={handlePackRipped}
							/>
						</motion.div>
					)}
				</div>

				{/* 固定高度底部交互与主按钮区（h-16，全程零位移） */}
				<div className="z-20 flex h-16 w-full flex-col items-center justify-center gap-1.5">
					{shuffleCards ? (
						<p className="font-medium text-muted-foreground text-xs tracking-wide">
							正在高速洗牌抽取中...
						</p>
					) : revealedCard ? (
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
								悬停看 3D 视差 · 点击或左右拖动可翻面查看卡背
							</span>
						</>
					) : isAllDone ? (
						<p className="text-muted-foreground text-xs">本轮卡包已全部拆封</p>
					) : (
						<>
							<Button
								variant="primary"
								size="lg"
								className="w-52 rounded-full"
								disabled={packDisabled || isRipping}
								loading={isRipping}
								loadingText="拆封中..."
								leftIcon={<Sparkles {...iconProps(16)} />}
								onClick={handleTriggerAutoDraw}
							>
								{mode === "single"
									? singleHistory.length === 0
										? "开始抽签"
										: "再抽一包"
									: mode === "pairing"
										? "自动拆包抽取"
										: "拆开此盲包"}
							</Button>
							<span className="text-muted-foreground text-[11px]">
								点击按钮自动抽卡，也可亲手向右滑动顶部封条撕开
							</span>
						</>
					)}
				</div>
			</div>

			{/* 底部独立记录区 / 卡册区（居中适度宽度，展开时不推挤舞台） */}
			{mode === "single" ? (
				<div className="mx-auto min-h-24 w-full max-w-4xl rounded-2xl border border-border/70 bg-card/65 p-4">
					<div className="mb-3 flex h-7 items-center justify-between gap-2">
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
							disabled={singleHistory.length === 0 || Boolean(shuffleCards)}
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
				<div className="mx-auto w-full max-w-4xl rounded-2xl border border-border/70 bg-card/70 p-4">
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
				<div className="mx-auto flex w-full max-w-4xl flex-col gap-3 rounded-2xl border border-border/70 bg-card/65 p-4">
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
