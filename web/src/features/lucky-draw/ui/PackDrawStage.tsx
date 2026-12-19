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
import {
	type PointerEvent as ReactPointerEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { resolveCardBundle, resolvePackCoverUrl } from "../lib/card-scenes";
import { playCardSwipeSound, playPackRipSound, playSlabRevealSound } from "../lib/pack-sound";
import type { PackBeat } from "../lib/pack-webgl";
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

interface PackCardItem {
	id: string;
	title: string;
	badge: string;
	subtitle: string;
	serial: string;
	imageUrl: string;
	zonesUrl?: string;
	distantUrl?: string;
	backMediaUrl?: string;
	personaLabel?: string;
	archetype?: string;
	lore?: string;
	highlight: boolean;
	gradeCaption: string;
}

// 真实手握卡堆的有机纸牌错落偏移（杜绝机械平移感）
const STACK_OFFSET_X = [0, 10, -11, 13, -12, 8] as const;
const STACK_OFFSET_Y = [0, 6, 12, 17, 22, 26] as const;
const STACK_ROT_Z = [0, -2.2, 2.3, -2.9, 3.1, -2.1] as const;

interface FlyingCardState {
	cardIndex: number;
	dir: number;
	startX: number;
	startY: number;
	startZ: number;
	startRotX: number;
	startRotY: number;
	startRotZ: number;
	progress: number;
}

interface FoilCardDeckProps {
	/** 顺序为 [陪跑卡 1, ..., 陪跑卡 k, 压轴中签卡]，最后一张永远是本轮最终中签卡。 */
	cards: readonly PackCardItem[];
	/** auto 自动节奏依次 3D 弧线翻过卡堆；manual 由用户亲手拖拽/轻点/滚轮划切每张卡。 */
	autoPlay: boolean;
	soundEnabled: boolean;
	/** 外部按钮触发一次手动翻切（递增信号）。 */
	flickTriggerSignal: number;
	onRemainingChange: (remaining: number) => void;
	onComplete: () => void;
}

/**
 * 120fps 真实物理 3D 扇形卡堆与弧线翻切引擎（零 React 拖拽重渲染、零冲击屏幕回弹、零指针粘滞）：
 * - 拖拽首张卡时按真实手腕支点自然偏移 + Z 轴微抬 + 3D 偏航角旋转，底层下一张同步回正；
 * - 松手切卡时从当前坐标与姿态连续滑出弧线，越过卡堆宽度后绕向后方沉入淡出（绝不向前冲击镜头）；
 * - 完整指针取消闭环（lostpointercapture + window pointerup/cancel/blur + buttons===0），
 *   按住拖到窗口外松开再移回绝不粘滞。
 */
function FoilCardDeck({
	cards,
	autoPlay,
	soundEnabled,
	flickTriggerSignal,
	onRemainingChange,
	onComplete,
}: FoilCardDeckProps) {
	const stageRef = useRef<HTMLDivElement>(null);
	const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
	const onCompleteRef = useRef(onComplete);
	onCompleteRef.current = onComplete;
	const onRemainingRef = useRef(onRemainingChange);
	onRemainingRef.current = onRemainingChange;
	const soundRef = useRef(soundEnabled);
	soundRef.current = soundEnabled;
	const lastSignalRef = useRef(flickTriggerSignal);

	const simRef = useRef({
		topIndex: 0,
		completed: false,
		// 悬停轻倾角
		hoverRx: 0,
		hoverRy: 0,
		targetHoverRx: 0,
		targetHoverRy: 0,
		// 当前顶卡拖拽弹簧位置
		dragX: 0,
		dragY: 0,
		targetDragX: 0,
		targetDragY: 0,
		dragging: false,
		activePointerId: -1,
		dragStartX: 0,
		dragStartY: 0,
		dragLastX: 0,
		dragLastTime: 0,
		dragVelX: 0,
		movedPx: 0,
		// 飞行中的已翻过卡牌（绕向卡堆后方淡出）
		flying: [] as FlyingCardState[],
		// 自动翻切节奏计时器（秒）
		autoElapsed: 0,
		nextAutoFlickAt: 0.36,
		autoFlickCount: 0,
		settleAfterLastAt: -1,
	});

	const cleanupWindowDragRef = useRef<(() => void) | null>(null);

	const commitTopCardFlick = useCallback(
		(dir: number) => {
			const s = simRef.current;
			const lastIndex = cards.length - 1;
			if (s.completed || s.topIndex >= lastIndex) return;

			const curX = s.dragX;
			const curY = s.dragY;
			const absX = Math.abs(curX);
			s.flying.push({
				cardIndex: s.topIndex,
				dir: dir >= 0 ? 1 : -1,
				startX: curX,
				startY: curY - absX * 0.045,
				startZ: Math.min(18, absX * 0.08),
				startRotX: -curY * 0.035,
				startRotY: curX * 0.13,
				startRotZ: curX * 0.055,
				progress: 0,
			});

			s.topIndex += 1;
			s.dragX = 0;
			s.dragY = 0;
			s.targetDragX = 0;
			s.targetDragY = 0;
			if (soundRef.current) playCardSwipeSound();
			onRemainingRef.current(Math.max(0, lastIndex - s.topIndex));

			if (s.topIndex >= lastIndex && s.settleAfterLastAt < 0) {
				// 最后一张压轴卡露出后稍作悬停（360ms），再丝滑装入 3D 亚克力评级壳
				s.settleAfterLastAt = s.autoElapsed + 0.36;
			}
		},
		[cards.length],
	);

	const finishDrag = useCallback(
		(cancelled: boolean) => {
			const s = simRef.current;
			if (!s.dragging) return;
			s.dragging = false;
			s.activePointerId = -1;
			cleanupWindowDragRef.current?.();
			cleanupWindowDragRef.current = null;

			if (cancelled) {
				s.targetDragX = 0;
				s.targetDragY = 0;
				return;
			}

			const absX = Math.abs(s.targetDragX);
			const fastFlick = Math.abs(s.dragVelX) > 420 && absX > 24;
			const quickTap = s.movedPx < 10;

			if (absX > 72 || fastFlick) {
				const dir = (s.targetDragX !== 0 ? s.targetDragX : s.dragVelX) >= 0 ? 1 : -1;
				commitTopCardFlick(dir);
			} else if (quickTap) {
				const dir = s.topIndex % 2 === 0 ? -1 : 1;
				commitTopCardFlick(dir);
			} else {
				s.targetDragX = 0;
				s.targetDragY = 0;
			}
		},
		[commitTopCardFlick],
	);

	// 响应外部「翻开下一张」按钮
	useEffect(() => {
		if (flickTriggerSignal !== lastSignalRef.current) {
			lastSignalRef.current = flickTriggerSignal;
			if (flickTriggerSignal > 0) {
				const s = simRef.current;
				commitTopCardFlick(s.topIndex % 2 === 0 ? -1 : 1);
			}
		}
	}, [commitTopCardFlick, flickTriggerSignal]);

	// 120fps 统一驱动自动翻切、手动阻尼弹簧与 3D 弧线绕后动画
	useEffect(() => {
		const count = cards.length;
		const lastIndex = count - 1;
		onRemainingRef.current(Math.max(0, lastIndex));

		if (count <= 1) {
			onCompleteRef.current();
			return;
		}

		let rafId = 0;
		let prevTime: number | null = null;

		const tick = (now: number) => {
			if (prevTime === null) prevTime = now;
			const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
			prevTime = now;

			const s = simRef.current;
			s.autoElapsed += dt;

			// 自动抽卡模式：按自然加速→戏剧停顿的节奏依次 3D 弧线翻过陪跑卡
			if (autoPlay && !s.dragging && s.topIndex < lastIndex) {
				if (s.autoElapsed >= s.nextAutoFlickAt) {
					const dir = s.autoFlickCount % 2 === 0 ? -1 : 1;
					s.autoFlickCount += 1;
					commitTopCardFlick(dir);
					const remaining = lastIndex - s.topIndex;
					// 越靠近最后一张中签卡节奏越有悬念感
					const gap = remaining <= 1 ? 0.56 : remaining === 2 ? 0.44 : 0.34;
					s.nextAutoFlickAt = s.autoElapsed + gap;
				}
			}

			// 最后一张压轴卡定格片刻后触发装壳
			if (s.settleAfterLastAt >= 0 && s.autoElapsed >= s.settleAfterLastAt && !s.completed) {
				s.completed = true;
				onCompleteRef.current();
				return;
			}

			// 指数平滑悬停倾角与拖拽回正（无过冲冲击）
			const hoverEase = 1 - Math.exp(-12 * dt);
			s.hoverRx += (s.targetHoverRx - s.hoverRx) * hoverEase;
			s.hoverRy += (s.targetHoverRy - s.hoverRy) * hoverEase;

			const dragEase = s.dragging ? 1 - Math.exp(-32 * dt) : 1 - Math.exp(-15 * dt);
			s.dragX += (s.targetDragX - s.dragX) * dragEase;
			s.dragY += (s.targetDragY - s.dragY) * dragEase;

			// 推进所有正在飞绕至卡堆后方的卡牌进度
			for (let i = s.flying.length - 1; i >= 0; i--) {
				s.flying[i].progress += dt / 0.58;
				if (s.flying[i].progress >= 1) {
					s.flying.splice(i, 1);
				}
			}

			const dragRatio = Math.min(1, Math.abs(s.dragX) / 190);
			const viewportW = typeof window !== "undefined" ? window.innerWidth : 1200;
			const swingX = Math.min(285, Math.max(175, viewportW * 0.24));

			for (let i = 0; i < count; i++) {
				const el = cardRefs.current[i];
				if (!el) continue;

				const fly = s.flying.find((f) => f.cardIndex === i);
				if (fly) {
					const t = Math.min(1, fly.progress);
					const apexX = fly.dir * swingX;
					const apexY = -20;
					const apexZ = 10; // 克制的 Z 抬升：绝不冲击屏幕！
					const apexRotY = fly.dir * 38;
					const apexRotZ = fly.dir * 13;

					let x: number;
					let y: number;
					let z: number;
					let rotX: number;
					let rotY: number;
					let rotZ: number;
					let scale: number;
					let opacity: number;
					let zIndex: number;

					if (t < 0.44) {
						// 阶段 1：从松手瞬间的真实位置与角度平滑荡出侧方弧线
						const k = 1 - (1 - t / 0.44) ** 2.2;
						x = fly.startX + (apexX - fly.startX) * k;
						y = fly.startY + (apexY - fly.startY) * k;
						z = fly.startZ + (apexZ - fly.startZ) * k;
						rotX = fly.startRotX * (1 - k);
						rotY = fly.startRotY + (apexRotY - fly.startRotY) * k;
						rotZ = fly.startRotZ + (apexRotZ - fly.startRotZ) * k;
						scale = 1 - 0.04 * k;
						opacity = 1;
						zIndex = 90;
					} else {
						// 阶段 2：越过卡堆外缘后平滑绕入卡堆后方沉降淡出
						const p = (t - 0.44) / 0.56;
						const k = p * p * (3 - 2 * p);
						x = apexX + (fly.dir * 86 - apexX) * k;
						y = apexY + (24 - apexY) * k;
						z = apexZ + (-130 - apexZ) * k;
						rotX = 0;
						rotY = apexRotY * (1 - k * 0.85);
						rotZ = apexRotZ * (1 - k * 0.7);
						scale = 0.96 - 0.14 * k;
						opacity = Math.max(0, 1 - p * 1.12);
						zIndex = 10;
					}

					el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, ${z.toFixed(2)}px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) rotateZ(${rotZ.toFixed(2)}deg) scale(${scale.toFixed(4)})`;
					el.style.opacity = opacity.toFixed(3);
					el.style.zIndex = String(zIndex);
					el.style.visibility = opacity > 0.01 ? "visible" : "hidden";
					continue;
				}

				const slot = i - s.topIndex;
				if (slot < 0) {
					// 已完成飞出动画的卡牌隐藏
					el.style.opacity = "0";
					el.style.visibility = "hidden";
					continue;
				}

				if (slot > 4) {
					el.style.opacity = "0";
					el.style.visibility = "hidden";
					continue;
				}

				const baseIdx = Math.min(slot, STACK_OFFSET_X.length - 1);
				let x: number = STACK_OFFSET_X[baseIdx];
				let y: number = STACK_OFFSET_Y[baseIdx];
				let z = -slot * 20;
				let rotX = s.hoverRx * (slot === 0 ? 1 : 0.45);
				let rotY = s.hoverRy * (slot === 0 ? 1 : 0.45);
				let rotZ: number = STACK_ROT_Z[baseIdx];
				let scale = 1 - slot * 0.018;

				if (slot === 0) {
					const absX = Math.abs(s.dragX);
					x += s.dragX;
					y += s.dragY - absX * 0.045;
					z += Math.min(18, absX * 0.08);
					rotX += -s.dragY * 0.035;
					rotY += s.dragX * 0.13;
					rotZ += s.dragX * 0.055;
				} else if (slot === 1 && dragRatio > 0.005) {
					// 拖动首张卡时，下一张卡同步从错落姿态回正迎上
					x *= 1 - dragRatio * 0.85;
					y *= 1 - dragRatio * 0.85;
					z += dragRatio * 18;
					rotZ *= 1 - dragRatio * 0.85;
					scale = scale + (1 - scale) * dragRatio * 0.85;
				}

				el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, ${z.toFixed(2)}px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) rotateZ(${rotZ.toFixed(2)}deg) scale(${scale.toFixed(4)})`;
				el.style.opacity = "1";
				el.style.zIndex = String(60 - slot * 6);
				el.style.visibility = "visible";
			}

			rafId = window.requestAnimationFrame(tick);
		};

		rafId = window.requestAnimationFrame(tick);
		return () => {
			window.cancelAnimationFrame(rafId);
			cleanupWindowDragRef.current?.();
			cleanupWindowDragRef.current = null;
		};
	}, [autoPlay, cards, commitTopCardFlick]);

	const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (autoPlay) return;
		if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
		const s = simRef.current;
		if (s.completed || s.topIndex >= cards.length - 1) return;

		try {
			event.currentTarget.setPointerCapture(event.pointerId);
		} catch {
			// 由 window 全局监听兜底
		}
		s.dragging = true;
		s.activePointerId = event.pointerId;
		s.dragStartX = event.clientX;
		s.dragStartY = event.clientY;
		s.dragLastX = event.clientX;
		s.dragLastTime = performance.now();
		s.dragVelX = 0;
		s.movedPx = 0;

		cleanupWindowDragRef.current?.();
		const onWinUp = (ev: PointerEvent) => {
			if (ev.pointerId === s.activePointerId) finishDrag(false);
		};
		const onWinCancel = () => finishDrag(true);
		window.addEventListener("pointerup", onWinUp);
		window.addEventListener("pointercancel", onWinCancel);
		window.addEventListener("blur", onWinCancel);
		cleanupWindowDragRef.current = () => {
			window.removeEventListener("pointerup", onWinUp);
			window.removeEventListener("pointercancel", onWinCancel);
			window.removeEventListener("blur", onWinCancel);
		};
	};

	const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
		const s = simRef.current;
		if (s.dragging && event.pointerType === "mouse" && event.buttons === 0) {
			finishDrag(true);
			return;
		}

		if (s.dragging) {
			if (event.pointerId !== s.activePointerId) return;
			const now = performance.now();
			const stepDt = Math.max(8, now - s.dragLastTime) / 1000;
			const instVel = (event.clientX - s.dragLastX) / stepDt;
			s.dragVelX = s.dragVelX * 0.55 + instVel * 0.45;
			s.dragLastX = event.clientX;
			s.dragLastTime = now;

			const rawDx = event.clientX - s.dragStartX;
			const rawDy = event.clientY - s.dragStartY;
			s.movedPx = Math.max(s.movedPx, Math.hypot(rawDx, rawDy));
			// 超出 230px 后软性阻尼限制，手感自然不脱靶
			const clampedDx =
				Math.abs(rawDx) <= 230
					? rawDx
					: Math.sign(rawDx) * (230 + (Math.abs(rawDx) - 230) * 0.25);
			s.targetDragX = Math.max(-310, Math.min(310, clampedDx));
			s.targetDragY = Math.max(-68, Math.min(68, rawDy * 0.28));
			return;
		}

		const rect = stageRef.current?.getBoundingClientRect();
		if (!rect || rect.width === 0 || rect.height === 0) return;
		const px = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
		const py = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
		s.targetHoverRx = (0.5 - py) * 12;
		s.targetHoverRy = (px - 0.5) * 14;
	};

	const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (!simRef.current.dragging) return;
		if (event.currentTarget.hasPointerCapture(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
		finishDrag(event.type === "pointercancel");
	};

	const handleLostPointerCapture = () => {
		if (simRef.current.dragging) {
			finishDrag(true);
		}
	};

	const handlePointerLeave = () => {
		const s = simRef.current;
		if (s.dragging) return;
		s.targetHoverRx = 0;
		s.targetHoverRy = 0;
	};

	return (
		<div
			ref={stageRef}
			onPointerDown={handlePointerDown}
			onPointerMove={handlePointerMove}
			onPointerUp={handlePointerUp}
			onPointerCancel={handlePointerUp}
			onLostPointerCapture={handleLostPointerCapture}
			onPointerLeave={handlePointerLeave}
			className={cn(
				"relative flex h-116 w-full touch-none items-center justify-center overflow-visible select-none",
				!autoPlay && "cursor-grab active:cursor-grabbing",
			)}
		>
			{cards.map((card, index) => (
				<div
					key={card.id}
					ref={(node) => {
						cardRefs.current[index] = node;
					}}
					className="pointer-events-none absolute will-change-transform"
				>
					<ParallaxFoilCard {...card} interactive={false} enableFlip={false} />
				</div>
			))}
			<div className="v-stage-floor-shadow pointer-events-none absolute -bottom-2 h-4 w-72 rounded-full" />
		</div>
	);
}

/**
 * 画廊级大空间 3D 拆卡包主舞台：
 * - 后台可配置「自动抽卡 / 手动划卡」两种流畅交互，共用同一套 120fps 真实 3D 扇形卡堆与弧线翻切引擎；
 * - 无左右边界裁剪、无冲击屏幕回弹、无拖出窗外粘滞指针；
 * - 揭晓后的卡牌装入双面 3D 亚克力评级壳，支持真分层 WebGL2 深度视差与翻转查看角色档案/背面视频。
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
	const [autoRipSignal, setAutoRipSignal] = useState(0);
	const [packBeat, setPackBeat] = useState<PackBeat>("sealed");
	const isRipping = packBeat === "tearing" || packBeat === "extracting";

	// 正在翻切的 3D 扇形卡堆（最后一张为最终中签卡）
	const [deckCards, setDeckCards] = useState<PackCardItem[] | null>(null);
	const [deckRemaining, setDeckRemaining] = useState(0);
	const [flickSignal, setFlickSignal] = useState(0);
	const [pendingReveal, setPendingReveal] = useState<{
		mode: DrawMode;
		card: PackCardItem;
		singleRecord?: SingleDrawRecord;
		pairing?: { fromId: string; toId: string };
	} | null>(null);

	// 最终揭晓展示卡（单人 / 互抽 / 翻牌共用统一舞台，绝不抖动）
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
		setDeckCards(null);
		setDeckRemaining(0);
		setFlickSignal(0);
		setPendingReveal(null);
		setRevealedCard(null);
		setShowPairingSummary(false);
		setAutoRipSignal(0);
		setPackInstanceKey((k) => k + 1);
	}, []);

	const structureKey = `${mode}:${participants.length}`;
	useEffect(() => {
		if (!structureKey) return;
		resetStageLocal();
	}, [resetStageLocal, structureKey]);

	useEffect(() => {
		if (mode === "single" && singleHistory.length === 0 && !deckCards) {
			setRevealedCard(null);
			setPackBeat("sealed");
			setAutoRipSignal(0);
			setPackInstanceKey((k) => k + 1);
		}
	}, [deckCards, mode, singleHistory.length]);

	useEffect(() => {
		if (mode === "pairing" && pairingRevealed.length === 0 && !deckCards) {
			setRevealedCard(null);
			setShowPairingSummary(false);
			setPackBeat("sealed");
			setAutoRipSignal(0);
			setPackInstanceKey((k) => k + 1);
		}
	}, [deckCards, mode, pairingRevealed.length]);

	useEffect(() => {
		if (mode === "flip" && flipDoneIds.size === 0 && !deckCards) {
			setRevealedCard(null);
			setPackBeat("sealed");
			setAutoRipSignal(0);
			setPackInstanceKey((k) => k + 1);
		}
	}, [deckCards, flipDoneIds.size, mode]);

	const doneIdsForTurnMode = mode === "pairing" ? pairingDoneIds : flipDoneIds;
	const pendingTurnMembers = useMemo(
		() => participants.filter((p) => !doneIdsForTurnMode.has(p.id)),
		[doneIdsForTurnMode, participants],
	);
	const firstPendingMember = pendingTurnMembers[0] ?? null;

	useEffect(() => {
		if (mode === "single" || revealedCard || deckCards || isRipping) return;
		if (!selectedDrawerId || doneIdsForTurnMode.has(selectedDrawerId)) {
			setSelectedDrawerId(firstPendingMember?.id ?? null);
		}
	}, [
		deckCards,
		doneIdsForTurnMode,
		firstPendingMember,
		isRipping,
		mode,
		revealedCard,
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

	const peekImageUrl = useMemo(() => {
		if (mode === "flip" && selectedSlotIndex !== null) {
			return resolveCardBundle(selectedSlotIndex, artConfig).imageUrl;
		}
		if (mode === "pairing" && currentDrawer) {
			const idx = participantMap.get(currentDrawer.id)?.index ?? 0;
			return resolveCardBundle(idx + 1, artConfig).imageUrl;
		}
		return resolveCardBundle(singleHistory.length, artConfig).imageUrl;
	}, [artConfig, currentDrawer, mode, participantMap, selectedSlotIndex, singleHistory.length]);

	/** 构造单人或互抽模式的 3D 扇形卡堆（最后一张为最终中签卡）。 */
	const buildStackDeck = (
		winner: Participant,
		pool: readonly Participant[],
		subtitleForWinner: string,
		badgeForWinner: string,
		gradeCaption: string,
	): PackCardItem[] => {
		const winnerMeta = participantMap.get(winner.id);
		const winnerNum = (winnerMeta?.index ?? 0) + 1;
		const winnerBundle = resolveCardBundle(
			winnerNum - 1,
			artConfig,
			winner.cardImageUrl,
			winner.backMediaUrl,
		);
		const winnerCard: PackCardItem = {
			id: `win-${winner.id}-${Date.now()}`,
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
				id: `deck-${member.id}-${idx}`,
				title: member.name,
				badge: `CARD ${idx + 1}/${others.length + 1}`,
				subtitle: drawFlow === "manual" ? "划动或轻点翻下一张" : "正在翻牌揭晓",
				serial: String(memberNum).padStart(2, "0"),
				...bundle,
				highlight: false,
				gradeCaption,
			};
		});

		return [...decoyCards, winnerCard];
	};

	/** 铝箔盲包完全撕开且卡堆抽出后触发：进入 3D 扇形卡堆（自动翻切或手动划卡，由后台配置）。 */
	const handlePackRipped = () => {
		setPackBeat("sealed");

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

			const deck = buildStackDeck(
				winner,
				singleEligible.length >= 2 ? singleEligible : participants,
				`第 ${nextRound} 轮抽中`,
				"SELECTED · SSR",
				`#${String(nextRound).padStart(2, "0")}`,
			);
			const finalCard = deck[deck.length - 1];

			if (deck.length <= 1) {
				setRevealedCard(finalCard);
				onRecordSingleWinner(record);
				if (soundEnabled) playSlabRevealSound();
			} else {
				setPendingReveal({ mode: "single", card: finalCard, singleRecord: record });
				setDeckRemaining(deck.length - 1);
				setDeckCards(deck);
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
			const deck = buildStackDeck(
				target,
				poolExcludingSelf,
				`${currentDrawer.name} 抽到了`,
				"PAIRING · SSR",
				`#${String(order).padStart(2, "0")}`,
			);
			const finalCard = deck[deck.length - 1];

			if (deck.length <= 1) {
				setRevealedCard(finalCard);
				onRevealPairing(currentDrawer.id, target.id);
				if (soundEnabled) playSlabRevealSound();
			} else {
				setPendingReveal({
					mode: "pairing",
					card: finalCard,
					pairing: { fromId: currentDrawer.id, toId: target.id },
				});
				setDeckRemaining(deck.length - 1);
				setDeckCards(deck);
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
			const bundle = resolveCardBundle(
				isFocus ? 0 : selectedSlotIndex + 1,
				artConfig,
				currentDrawer.cardImageUrl,
				currentDrawer.backMediaUrl,
			);

			setRevealedCard({
				id: `flip-${selectedSlotIndex}-${currentDrawer.id}`,
				title: fallbackLot?.lot.label ?? "—",
				badge: isFocus ? "FOCUS · SSR" : "SIGN · FOIL",
				subtitle: `${currentDrawer.name} 拆开 #${String(selectedSlotIndex + 1).padStart(2, "0")} 号盲包`,
				serial: String(selectedSlotIndex + 1).padStart(2, "0"),
				...bundle,
				highlight: isFocus,
				gradeCaption: `#${String(selectedSlotIndex + 1).padStart(2, "0")}`,
			});
			if (soundEnabled) playSlabRevealSound();
		}
	};

	/** 卡堆全部翻完：压轴结果卡丝滑装入 3D 立体亚克力评级壳。 */
	const handleDeckComplete = useCallback(() => {
		setDeckCards(null);
		setDeckRemaining(0);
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

	const handleTriggerAutoDraw = () => {
		if (isRipping || deckCards || revealedCard) return;
		onUserAudioGesture?.();
		setAutoRipSignal((s) => s + 1);
	};

	const handleNextPack = () => {
		setRevealedCard(null);
		setPackBeat("sealed");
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
		!deckCards;
	const isFlipAllDone =
		mode === "flip" && flipDoneIds.size >= participants.length && !revealedCard;
	const isSingleExhausted =
		mode === "single" && singleEligible.length === 0 && !revealedCard && !deckCards;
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

	const selectorLocked =
		revealedCard !== null || deckCards !== null || isRipping || packBeat === "mouth";

	return (
		<div className="flex flex-col gap-5">
			{/* 互抽 / 翻牌模式顶部的精简控制条（取消重复的整页成员大网格，单行下拉切换 + 盲包编号） */}
			{mode !== "single" ? (
				<div className="mx-auto flex w-full max-w-4xl flex-col gap-3 rounded-2xl border border-border/70 bg-card/65 px-4 py-3">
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

			{/* 全幅无裁剪 3D 拆卡剧场：释放完整宽度空间，锁定固定高度实现零布局抖动 */}
			<div className="v-pack-stage relative flex h-148 flex-col items-center justify-between overflow-visible sm:h-160">
				<div className="relative flex w-full flex-1 items-center justify-center overflow-visible">
					{deckCards ? (
						<FoilCardDeck
							cards={deckCards}
							autoPlay={drawFlow === "auto"}
							soundEnabled={soundEnabled}
							flickTriggerSignal={flickSignal}
							onRemainingChange={setDeckRemaining}
							onComplete={handleDeckComplete}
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
							className="flex w-full items-center justify-center"
						>
							<BoosterPack
								sublabel={packSublabel}
								coverImageUrl={coverImageUrl}
								peekImageUrl={peekImageUrl}
								autoExtractAfterTear={drawFlow === "auto"}
								autoRipSignal={autoRipSignal}
								disabled={packDisabled}
								onBeatChange={setPackBeat}
								onRipStart={() => {
									onUserAudioGesture?.();
									if (soundEnabled) playPackRipSound();
								}}
								onCardSlide={() => {
									if (soundEnabled) playCardSwipeSound();
								}}
								onRipped={handlePackRipped}
							/>
						</motion.div>
					)}
				</div>

				{/* 固定高度底部交互与主按钮区（h-16，全程零位移） */}
				<div className="z-20 flex h-16 w-full flex-col items-center justify-center gap-1.5">
					{deckCards ? (
						drawFlow === "manual" ? (
							<>
								<Button
									variant="primary"
									size="md"
									className="rounded-full px-6"
									disabled={deckRemaining === 0}
									leftIcon={<Layers {...iconProps(16)} />}
									onClick={() => setFlickSignal((s) => s + 1)}
								>
									{deckRemaining > 0
										? `翻开下一张（剩 ${deckRemaining} 张）`
										: "压轴卡揭晓中..."}
								</Button>
								<span className="text-muted-foreground text-[11px]">
									左右拖划或轻点卡面即可 3D 翻切，最后一张为本轮中签卡
								</span>
							</>
						) : (
							<p className="font-medium text-muted-foreground text-xs tracking-wide">
								正在自动翻牌揭晓中...
							</p>
						)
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
								悬停看 3D 分层视差 · 点击或左右拖动翻面查看角色档案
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
								loadingText={
									packBeat === "extracting" ? "抽出卡堆中..." : "撕开中..."
								}
								leftIcon={<Sparkles {...iconProps(16)} />}
								onClick={handleTriggerAutoDraw}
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
										: "点击按钮或划撕顶部粉红封条，自动演绎撕包抽卡"}
							</span>
						</>
					)}
				</div>
			</div>

			{/* 底部独立记录区 / 卡册区 */}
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
							disabled={singleHistory.length === 0 || Boolean(deckCards)}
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
