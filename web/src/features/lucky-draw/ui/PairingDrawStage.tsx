import { Badge, Button, iconProps } from "@violet/ui";
import { cn } from "cn";
import { ArrowRight, Check, Eye, EyeOff, RotateCcw, Shuffle } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PairingRevealRecord, Participant } from "../model/types";

export interface PairingDrawStageProps {
	/** 固定 8 位参与成员。 */
	participants: readonly Participant[];
	/** 本轮完整的无自环配对映射（drawerId -> targetId）。 */
	pairingPlan: Readonly<Record<string, string>>;
	/** 已经完成抽取的配对记录。 */
	revealed: readonly PairingRevealRecord[];
	/** 揭晓一位成员的抽签结果。 */
	onReveal: (fromId: string, toId: string) => void;
	/** 重新洗牌开启新一轮互抽。 */
	onReset: () => void;
}

/**
 * 模式二（8 人互抽配对）主舞台：每人依次抽签且不抽到自己，支持即时遮盖防偷看与终局总览。
 */
export function PairingDrawStage({
	participants,
	pairingPlan,
	revealed,
	onReveal,
	onReset,
}: PairingDrawStageProps) {
	const revealedFromIds = useMemo(() => new Set(revealed.map((item) => item.fromId)), [revealed]);
	const participantMap = useMemo(
		() => new Map(participants.map((p) => [p.id, p])),
		[participants],
	);

	const firstPendingId = useMemo(
		() => participants.find((p) => !revealedFromIds.has(p.id))?.id ?? null,
		[participants, revealedFromIds],
	);

	const [selectedDrawerId, setSelectedDrawerId] = useState<string | null>(firstPendingId);
	const [isRolling, setIsRolling] = useState(false);
	const [rollingLabel, setRollingLabel] = useState<string>("");
	const [activeReveal, setActiveReveal] = useState<PairingRevealRecord | null>(null);
	const [showSummary, setShowSummary] = useState(false);
	const timerRef = useRef<number | null>(null);

	useEffect(() => {
		return () => {
			if (timerRef.current !== null) {
				window.clearTimeout(timerRef.current);
			}
		};
	}, []);

	// 当前选中人已抽过或重置后，自动落到下一位未抽成员
	useEffect(() => {
		if (activeReveal || isRolling) return;
		if (!selectedDrawerId || revealedFromIds.has(selectedDrawerId)) {
			setSelectedDrawerId(firstPendingId);
		}
	}, [activeReveal, firstPendingId, isRolling, revealedFromIds, selectedDrawerId]);

	// 外部重置时清理阶段状态
	useEffect(() => {
		if (revealed.length === 0 && !isRolling) {
			setActiveReveal(null);
			setShowSummary(false);
			setRollingLabel("");
			setSelectedDrawerId(participants[0]?.id ?? null);
		}
	}, [isRolling, participants, revealed.length]);

	const allDone = revealed.length >= participants.length && !activeReveal;
	const currentDrawer = selectedDrawerId ? (participantMap.get(selectedDrawerId) ?? null) : null;

	const handleDrawForCurrent = () => {
		if (!currentDrawer || isRolling || revealedFromIds.has(currentDrawer.id)) return;
		const targetId = pairingPlan[currentDrawer.id];
		const target = targetId ? participantMap.get(targetId) : undefined;
		if (!target) return;

		// 滚动视觉池排除抽签者本人，避免闪现自己名字引起怀疑
		const displayPool = participants.filter((p) => p.id !== currentDrawer.id);
		setIsRolling(true);

		const totalTicks = 18;
		let step = 0;
		const tick = () => {
			step += 1;
			if (step >= totalTicks) {
				setIsRolling(false);
				setRollingLabel(target.name);
				const record: PairingRevealRecord = {
					order: revealed.length + 1,
					fromId: currentDrawer.id,
					fromName: currentDrawer.name,
					toId: target.id,
					toName: target.name,
				};
				setActiveReveal(record);
				onReveal(currentDrawer.id, target.id);
				return;
			}
			const nextName = displayPool[step % displayPool.length]?.name ?? target.name;
			setRollingLabel(nextName);
			const delay = 52 + Math.round((step / totalTicks) ** 2.2 * 170);
			timerRef.current = window.setTimeout(tick, delay);
		};

		tick();
	};

	const handleHideAndNext = () => {
		setActiveReveal(null);
		setRollingLabel("");
		const nextPending = participants.find((p) => !revealedFromIds.has(p.id));
		setSelectedDrawerId(nextPending?.id ?? null);
	};

	const handleReset = () => {
		if (timerRef.current !== null) {
			window.clearTimeout(timerRef.current);
			timerRef.current = null;
		}
		setIsRolling(false);
		setActiveReveal(null);
		setShowSummary(false);
		setRollingLabel("");
		onReset();
	};

	return (
		<div className="flex flex-col gap-6">
			{/* 成员抽签进度栏：可点选任意未抽成员作为当前抽签者 */}
			<div className="rounded-2xl border border-border/80 bg-card/70 p-4">
				<div className="mb-3 flex items-center justify-between">
					<span className="font-medium text-muted-foreground text-xs">
						点击未抽签成员可切换当前抽签者
					</span>
					<span className="font-mono text-muted-foreground text-xs tabular-nums">
						已完成 {revealed.length} / {participants.length}
					</span>
				</div>
				<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
					{participants.map((person) => {
						const done = revealedFromIds.has(person.id);
						const isCurrent =
							!allDone &&
							((activeReveal && activeReveal.fromId === person.id) ||
								(!activeReveal && selectedDrawerId === person.id));

						return (
							<button
								key={person.id}
								type="button"
								disabled={done || isRolling || activeReveal !== null}
								onClick={() => setSelectedDrawerId(person.id)}
								className={cn(
									"flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
									isCurrent
										? "border-primary bg-primary/10 font-medium text-primary"
										: done
											? "border-border/50 bg-muted/50 text-muted-foreground"
											: "border-border/80 bg-background text-foreground hover:border-primary-hover hover:bg-accent/50",
									(done || isRolling || activeReveal !== null) &&
										"cursor-default",
								)}
							>
								<span className="truncate">{person.name}</span>
								{done ? (
									<Check {...iconProps(14, "shrink-0 text-success")} />
								) : isCurrent ? (
									<span className="size-2 shrink-0 rounded-full bg-primary" />
								) : null}
							</button>
						);
					})}
				</div>
			</div>

			{/* 中央抽签/揭晓卡 */}
			<div className="flex min-h-68 flex-col items-center justify-center rounded-2xl border border-border/80 bg-card px-6 py-8 text-center shadow-soft">
				<AnimatePresence mode="wait">
					{activeReveal ? (
						<motion.div
							key={`reveal-${activeReveal.fromId}`}
							initial={{ opacity: 0, scale: 0.96, y: 8 }}
							animate={{ opacity: 1, scale: 1, y: 0 }}
							exit={{ opacity: 0, scale: 0.96 }}
							transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
							className="flex w-full max-w-md flex-col items-center gap-5"
						>
							<Badge tone="accent">
								第 {activeReveal.order} 位抽签结果 · 请注意保密
							</Badge>
							<div className="flex flex-wrap items-center justify-center gap-3 text-lg">
								<span className="font-medium text-muted-foreground">
									{activeReveal.fromName}
								</span>
								<ArrowRight {...iconProps(16, "text-muted-foreground")} />
								<span className="rounded-xl bg-primary/10 px-4 py-1.5 font-semibold text-3xl text-primary tracking-tight">
									{activeReveal.toName}
								</span>
							</div>
							<p className="text-muted-foreground text-xs">
								记住你的配对对象后，点击下方按钮收起结果再把屏幕交给下一位
							</p>
							<Button
								variant="primary"
								size="lg"
								className="min-w-52 rounded-full"
								leftIcon={<EyeOff {...iconProps(16)} />}
								onClick={handleHideAndNext}
							>
								{revealed.length >= participants.length
									? "收起并完成本轮"
									: "我记住了，换下一位"}
							</Button>
						</motion.div>
					) : allDone ? (
						<motion.div
							key="all-done"
							initial={{ opacity: 0, y: 6 }}
							animate={{ opacity: 1, y: 0 }}
							exit={{ opacity: 0 }}
							className="flex w-full max-w-lg flex-col items-center gap-5"
						>
							<div className="flex flex-col gap-1.5">
								<p className="font-semibold text-foreground text-xl">
									8 人互抽已全部完成
								</p>
								<p className="text-muted-foreground text-sm">
									每位成员均已抽到唯一对象且无人抽中自己
								</p>
							</div>
							<div className="flex flex-wrap items-center justify-center gap-3">
								<Button
									variant="primary"
									size="md"
									className="rounded-full"
									leftIcon={
										showSummary ? (
											<EyeOff {...iconProps(16)} />
										) : (
											<Eye {...iconProps(16)} />
										)
									}
									onClick={() => setShowSummary((prev) => !prev)}
								>
									{showSummary ? "隐藏配对总览" : "展开全部配对结果"}
								</Button>
								<Button
									variant="outline"
									size="md"
									className="rounded-full"
									leftIcon={<RotateCcw {...iconProps(16)} />}
									onClick={handleReset}
								>
									重新洗牌
								</Button>
							</div>

							{showSummary ? (
								<div className="mt-2 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
									{revealed.map((item) => (
										<div
											key={item.fromId}
											className="flex items-center justify-between rounded-xl border border-border/80 bg-background px-4 py-2.5 text-sm"
										>
											<span className="font-medium text-foreground">
												{item.fromName}
											</span>
											<ArrowRight
												{...iconProps(14, "text-muted-foreground")}
											/>
											<span className="font-semibold text-primary">
												{item.toName}
											</span>
										</div>
									))}
								</div>
							) : null}
						</motion.div>
					) : (
						<motion.div
							key={`turn-${currentDrawer?.id ?? "none"}`}
							initial={{ opacity: 0, y: 6 }}
							animate={{ opacity: 1, y: 0 }}
							exit={{ opacity: 0, y: -6 }}
							className="flex w-full max-w-md flex-col items-center gap-5"
						>
							<div className="flex flex-col gap-1.5">
								<span className="text-muted-foreground text-xs">当前抽签者</span>
								<p className="font-semibold text-3xl text-foreground tracking-tight">
									{currentDrawer?.name ?? "—"}
								</p>
							</div>

							<div className="flex h-16 w-full max-w-xs items-center justify-center rounded-2xl border border-dashed border-border bg-muted/40 px-4">
								<span
									className={cn(
										"font-semibold text-xl tracking-tight",
										isRolling ? "text-primary" : "text-muted-foreground",
									)}
								>
									{isRolling ? rollingLabel : "待揭晓"}
								</span>
							</div>

							<Button
								variant="primary"
								size="lg"
								className="min-w-48 rounded-full"
								disabled={!currentDrawer || isRolling}
								loading={isRolling}
								loadingText="抽取中..."
								leftIcon={<Shuffle {...iconProps(16)} />}
								onClick={handleDrawForCurrent}
							>
								抽取我的配对
							</Button>
						</motion.div>
					)}
				</AnimatePresence>
			</div>
		</div>
	);
}
