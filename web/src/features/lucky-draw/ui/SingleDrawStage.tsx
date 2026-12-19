import { Badge, Button, iconProps } from "@violet/ui";
import { cn } from "cn";
import { RotateCcw, Sparkles, Trophy } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { buildRollSequence, resolveSingleDrawWinner } from "../model/engine";
import type { Participant, RigConfig, SingleDrawRecord } from "../model/types";

export interface SingleDrawStageProps {
	/** 固定 8 位参与成员。 */
	participants: readonly Participant[];
	/** 是否允许同一成员在多轮中被重复抽中。 */
	allowRepeat: boolean;
	/** 隐蔽规则配置，仅在决定落点时读取。 */
	rig: RigConfig;
	/** 已完成的历史中奖记录。 */
	history: readonly SingleDrawRecord[];
	/** 本轮抽签揭晓后通知父组件写入记录。 */
	onRecordWinner: (record: SingleDrawRecord) => void;
	/** 重置本轮历史记录。 */
	onReset: () => void;
}

/**
 * 模式一（8 人抽选 1 人）主舞台：跑马灯平滑减速停在最终胜出者卡片上。
 */
export function SingleDrawStage({
	participants,
	allowRepeat,
	rig,
	history,
	onRecordWinner,
	onReset,
}: SingleDrawStageProps) {
	const [isRolling, setIsRolling] = useState(false);
	const [activeIndex, setActiveIndex] = useState<number | null>(null);
	const [latestWinner, setLatestWinner] = useState<SingleDrawRecord | null>(null);
	const timerRef = useRef<number | null>(null);

	const drawnIds = useMemo(() => new Set(history.map((item) => item.winnerId)), [history]);
	const eligibleParticipants = useMemo(
		() => (allowRepeat ? participants : participants.filter((p) => !drawnIds.has(p.id))),
		[allowRepeat, drawnIds, participants],
	);
	const isPoolExhausted = eligibleParticipants.length === 0;

	useEffect(() => {
		return () => {
			if (timerRef.current !== null) {
				window.clearTimeout(timerRef.current);
			}
		};
	}, []);

	// 外部触发重置时同步清理舞台高亮与当前揭晓态
	useEffect(() => {
		if (history.length === 0 && !isRolling) {
			setActiveIndex(null);
			setLatestWinner(null);
		}
	}, [history.length, isRolling]);

	const handleStartDraw = () => {
		if (isRolling || isPoolExhausted) return;

		const nextRound = history.length + 1;
		const winnerId = resolveSingleDrawWinner(
			eligibleParticipants.map((p) => p.id),
			nextRound,
			rig,
		);
		const orderedIds = participants.map((p) => p.id);
		const startIndex = activeIndex ?? Math.floor(Math.random() * orderedIds.length);
		const sequence = buildRollSequence(orderedIds, winnerId, startIndex, 24);
		if (sequence.length === 0) return;

		setIsRolling(true);
		setLatestWinner(null);

		let step = 0;
		const tick = () => {
			const currentIdx = sequence[step];
			setActiveIndex(currentIdx);
			step += 1;

			if (step >= sequence.length) {
				setIsRolling(false);
				const winner = participants[currentIdx];
				if (winner) {
					const record: SingleDrawRecord = {
						round: nextRound,
						winnerId: winner.id,
						winnerName: winner.name,
						timestamp: Date.now(),
					};
					setLatestWinner(record);
					onRecordWinner(record);
				}
				return;
			}

			// 前段明快滚动，后 45% 按三次方缓减速营造临近停牌的悬念感
			const progress = step / sequence.length;
			const delay =
				progress < 0.55 ? 58 : Math.round(58 + ((progress - 0.55) / 0.45) ** 2.6 * 290);
			timerRef.current = window.setTimeout(tick, delay);
		};

		tick();
	};

	const handleReset = () => {
		if (timerRef.current !== null) {
			window.clearTimeout(timerRef.current);
			timerRef.current = null;
		}
		setIsRolling(false);
		setActiveIndex(null);
		setLatestWinner(null);
		onReset();
	};

	return (
		<div className="flex flex-col gap-6">
			{/* 揭晓结果横幅 */}
			<AnimatePresence mode="wait">
				{latestWinner ? (
					<motion.div
						key={`winner-${latestWinner.round}-${latestWinner.winnerId}`}
						initial={{ opacity: 0, y: 10, scale: 0.98 }}
						animate={{ opacity: 1, y: 0, scale: 1 }}
						exit={{ opacity: 0, y: -6 }}
						transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
						className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-primary/30 bg-primary/5 px-6 py-5 text-center shadow-soft"
					>
						<div className="inline-flex items-center gap-1.5 rounded-full bg-primary/12 px-3 py-1 font-medium text-primary text-xs">
							<Trophy {...iconProps(14)} />第 {latestWinner.round} 轮抽签结果
						</div>
						<p className="font-semibold text-3xl text-foreground tracking-tight sm:text-4xl">
							{latestWinner.winnerName}
						</p>
					</motion.div>
				) : (
					<motion.div
						key="idle-banner"
						initial={{ opacity: 0 }}
						animate={{ opacity: 1 }}
						exit={{ opacity: 0 }}
						className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-border/80 bg-card/60 px-6 py-5 text-center"
					>
						<p className="font-medium text-foreground text-sm">
							{isRolling
								? "正在随机抽取中..."
								: isPoolExhausted
									? "8 位成员均已抽完，可点击重新开始"
									: "点击下方按钮，从 8 位成员中随机抽选 1 位"}
						</p>
						<p className="text-muted-foreground text-xs">
							当前候选池 {eligibleParticipants.length} / {participants.length} 人
						</p>
					</motion.div>
				)}
			</AnimatePresence>

			{/* 8 人成员网格 */}
			<div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
				{participants.map((person, index) => {
					const isHighlighted = activeIndex === index;
					const isCurrentWinner =
						!isRolling && latestWinner?.winnerId === person.id && isHighlighted;
					const isConsumed = !allowRepeat && drawnIds.has(person.id) && !isCurrentWinner;

					return (
						<motion.div
							key={person.id}
							animate={{
								scale: isCurrentWinner ? 1.03 : isHighlighted ? 1.015 : 1,
							}}
							transition={{ duration: 0.14 }}
							className={cn(
								"relative flex min-h-26 flex-col justify-between rounded-2xl border p-4 transition-colors duration-150",
								isCurrentWinner
									? "border-primary bg-primary/10 shadow-soft ring-2 ring-primary/35"
									: isHighlighted
										? "border-primary/70 bg-selected shadow-soft"
										: isConsumed
											? "border-border/50 bg-muted/40 opacity-55"
											: "border-border/80 bg-card",
							)}
						>
							<div className="flex items-center justify-between gap-2">
								<span
									className={cn(
										"font-mono text-xs tabular-nums",
										isHighlighted ? "text-primary" : "text-muted-foreground",
									)}
								>
									{String(index + 1).padStart(2, "0")}
								</span>
								{isCurrentWinner ? (
									<Badge tone="accent">已抽中</Badge>
								) : isConsumed ? (
									<Badge tone="neutral">已中签</Badge>
								) : null}
							</div>
							<p
								className={cn(
									"truncate font-semibold text-base tracking-tight sm:text-lg",
									isCurrentWinner ? "text-primary" : "text-foreground",
								)}
								title={person.name}
							>
								{person.name}
							</p>
						</motion.div>
					);
				})}
			</div>

			{/* 主操作按钮 */}
			<div className="flex flex-wrap items-center justify-center gap-3 pt-1">
				<Button
					variant="primary"
					size="lg"
					className="min-w-48 rounded-full"
					disabled={isRolling || isPoolExhausted}
					loading={isRolling}
					loadingText="抽签中..."
					leftIcon={<Sparkles {...iconProps(16)} />}
					onClick={handleStartDraw}
				>
					{history.length === 0 ? "开始抽签" : "再抽一次"}
				</Button>
				{history.length > 0 ? (
					<Button
						variant="ghost"
						size="lg"
						className="rounded-full"
						disabled={isRolling}
						leftIcon={<RotateCcw {...iconProps(16)} />}
						onClick={handleReset}
					>
						清空记录
					</Button>
				) : null}
			</div>

			{/* 简洁历史记录 */}
			{history.length > 0 ? (
				<div className="rounded-2xl border border-border/70 bg-card/60 p-4">
					<div className="mb-3 flex items-center justify-between">
						<span className="font-medium text-muted-foreground text-xs">抽签记录</span>
						<span className="font-mono text-muted-foreground text-xs tabular-nums">
							共 {history.length} 轮
						</span>
					</div>
					<div className="flex flex-wrap gap-2">
						{history.map((item) => (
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
				</div>
			) : null}
		</div>
	);
}
