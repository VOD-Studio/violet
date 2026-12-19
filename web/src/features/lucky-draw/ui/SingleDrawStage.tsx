import { Badge, Button, iconProps } from "@violet/ui";
import { cn } from "cn";
import { RotateCcw, Sparkles, Trophy } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { buildRollSequence, resolveSingleDrawWinner } from "../model/engine";
import type { Participant, RigConfig, SingleDrawRecord } from "../model/types";

export interface SingleDrawStageProps {
	/** 参与成员列表（2..24 人）。 */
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

function getParticipantGridClass(count: number): string {
	if (count <= 2) return "grid-cols-2";
	if (count <= 3 || count === 5 || count === 6) return "grid-cols-2 sm:grid-cols-3";
	if (count <= 12) return "grid-cols-2 sm:grid-cols-4";
	return "grid-cols-2 sm:grid-cols-4 md:grid-cols-6";
}

/**
 * 模式一（抽选 1 人）主舞台：固定高度容器消除布局抖动，跑马灯平滑减速停在胜出者卡片。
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

	// 外部重置或名单人数变更时同步清理舞台高亮与当前揭晓态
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
		const sequence = buildRollSequence(orderedIds, winnerId, startIndex, 20);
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

			// 前段明快滚动，后 45% 缓减速停牌；人数较多时适度提速控制总时长
			const baseDelay = participants.length > 12 ? 42 : 56;
			const progress = step / sequence.length;
			const delay =
				progress < 0.55
					? baseDelay
					: Math.round(baseDelay + ((progress - 0.55) / 0.45) ** 2.6 * 270);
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
			{/* 固定高度结果横幅：空闲 / 抽签中 / 揭晓态容器尺寸完全一致，零高度抖动 */}
			<div
				className={cn(
					"flex h-28 flex-col items-center justify-center gap-1.5 rounded-2xl border px-6 text-center transition-colors duration-200",
					latestWinner
						? "border-primary/35 bg-primary/5 shadow-soft"
						: "border-border/80 bg-card/60",
				)}
			>
				{latestWinner ? (
					<>
						<div className="inline-flex h-6 items-center gap-1.5 rounded-full bg-primary/12 px-3 font-medium text-primary text-xs">
							<Trophy {...iconProps(14)} />第 {latestWinner.round} 轮抽签结果
						</div>
						<p className="max-w-full truncate font-semibold text-3xl text-foreground tracking-tight sm:text-4xl">
							{latestWinner.winnerName}
						</p>
					</>
				) : (
					<>
						<p className="font-medium text-foreground text-sm">
							{isRolling
								? "正在随机抽取中..."
								: isPoolExhausted
									? `全部 ${participants.length} 位成员均已抽完，可点击清空记录重新开始`
									: `点击下方按钮，从 ${participants.length} 位成员中随机抽选 1 位`}
						</p>
						<p className="font-mono text-muted-foreground text-xs tabular-nums">
							当前候选池 {eligibleParticipants.length} / {participants.length} 人
						</p>
					</>
				)}
			</div>

			{/* 成员网格：固定单卡高度与顶部状态槽位，杜绝行高跳动 */}
			<div
				className={cn("grid gap-3 sm:gap-4", getParticipantGridClass(participants.length))}
			>
				{participants.map((person, index) => {
					const isHighlighted = activeIndex === index;
					const isCurrentWinner =
						!isRolling && latestWinner?.winnerId === person.id && isHighlighted;
					const isConsumed = !allowRepeat && drawnIds.has(person.id) && !isCurrentWinner;

					return (
						<div
							key={person.id}
							className={cn(
								"relative flex h-24 flex-col justify-between rounded-2xl border p-4 transition-colors duration-150",
								isCurrentWinner
									? "border-primary bg-primary/10 shadow-soft ring-2 ring-primary/35"
									: isHighlighted
										? "border-primary bg-selected shadow-soft"
										: isConsumed
											? "border-border/50 bg-muted/40 opacity-55"
											: "border-border/80 bg-card",
							)}
						>
							<div className="flex h-5 items-center justify-between gap-2">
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
									"truncate font-semibold text-base tracking-tight",
									isCurrentWinner ? "text-primary" : "text-foreground",
								)}
								title={person.name}
							>
								{person.name}
							</p>
						</div>
					);
				})}
			</div>

			{/* 固定宽度主按钮：不动态增减相邻按钮，避免居中横移 */}
			<div className="flex items-center justify-center pt-1">
				<Button
					variant="primary"
					size="lg"
					className="w-52 rounded-full"
					disabled={isRolling || isPoolExhausted}
					loading={isRolling}
					loadingText="抽签中..."
					leftIcon={<Sparkles {...iconProps(16)} />}
					onClick={handleStartDraw}
				>
					{history.length === 0 ? "开始抽签" : "再抽一次"}
				</Button>
			</div>

			{/* 常驻抽签记录卡片：从 0 轮到 N 轮始终占位，避免突然撑开布局 */}
			<div className="min-h-24 rounded-2xl border border-border/70 bg-card/60 p-4">
				<div className="mb-3 flex h-7 items-center justify-between gap-2">
					<div className="flex items-center gap-2">
						<span className="font-medium text-muted-foreground text-xs">抽签记录</span>
						<span className="font-mono text-muted-foreground text-xs tabular-nums">
							共 {history.length} 轮
						</span>
					</div>
					<Button
						variant="ghost"
						size="sm"
						disabled={isRolling || history.length === 0}
						leftIcon={<RotateCcw {...iconProps(14)} />}
						onClick={handleReset}
					>
						清空记录
					</Button>
				</div>
				{history.length === 0 ? (
					<p className="text-muted-foreground text-xs">暂无抽签记录</p>
				) : (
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
				)}
			</div>
		</div>
	);
}
