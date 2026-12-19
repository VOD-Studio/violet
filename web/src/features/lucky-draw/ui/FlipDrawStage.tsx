import { Badge, Button, iconProps, Tag } from "@violet/ui";
import { cn } from "cn";
import { Check, ChevronDown, ChevronUp, RotateCcw, Sparkles } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import type { DrawLot, FlipSlot, Participant } from "../model/types";

export interface FlipDrawStageProps {
	/** 固定 8 位参与成员。 */
	participants: readonly Participant[];
	/** 全部 8 条签文定义。 */
	lots: readonly DrawLot[];
	/** 8 个卡槽的当前状态。 */
	deck: readonly FlipSlot[];
	/** 当前成员点击指定卡槽执行翻牌。 */
	onFlip: (slotIndex: number, personId: string) => void;
	/** 重新洗牌开启新一轮。 */
	onReset: () => void;
}

/**
 * 模式三（8 张签轮流翻牌）主舞台：8 张扣盖卡牌任意点选翻开，下方可查看透明签文池。
 */
export function FlipDrawStage({ participants, lots, deck, onFlip, onReset }: FlipDrawStageProps) {
	const lotMap = useMemo(() => new Map(lots.map((l) => [l.id, l])), [lots]);
	const participantMap = useMemo(
		() => new Map(participants.map((p) => [p.id, p])),
		[participants],
	);
	const drawnPersonIds = useMemo(
		() =>
			new Set(
				deck.map((slot) => slot.revealedById).filter((id): id is string => id !== null),
			),
		[deck],
	);

	const firstPendingId = useMemo(
		() => participants.find((p) => !drawnPersonIds.has(p.id))?.id ?? null,
		[drawnPersonIds, participants],
	);

	const [currentPersonId, setCurrentPersonId] = useState<string | null>(firstPendingId);
	const [showPoolPreview, setShowPoolPreview] = useState(false);

	useEffect(() => {
		if (!currentPersonId || drawnPersonIds.has(currentPersonId)) {
			setCurrentPersonId(firstPendingId);
		}
	}, [currentPersonId, drawnPersonIds, firstPendingId]);

	const revealedCount = drawnPersonIds.size;
	const allRevealed = revealedCount >= participants.length;
	const currentPerson = currentPersonId ? (participantMap.get(currentPersonId) ?? null) : null;

	const handleCardClick = (slotIndex: number) => {
		if (!currentPersonId || allRevealed) return;
		const slot = deck[slotIndex];
		if (!slot || slot.revealedById !== null) return;
		onFlip(slotIndex, currentPersonId);
	};

	return (
		<div className="flex flex-col gap-6">
			{/* 当前翻牌者与成员进度 */}
			<div className="rounded-2xl border border-border/80 bg-card/70 p-4">
				<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
					<div className="flex items-center gap-2 text-sm">
						{allRevealed ? (
							<span className="font-medium text-foreground">全部 8 张签已翻开</span>
						) : (
							<>
								<span className="text-muted-foreground">请</span>
								<span className="rounded-lg bg-primary/10 px-2.5 py-0.5 font-semibold text-primary">
									{currentPerson?.name ?? "—"}
								</span>
								<span className="text-muted-foreground">任选一张牌翻开</span>
							</>
						)}
					</div>
					<span className="font-mono text-muted-foreground text-xs tabular-nums">
						已翻 {revealedCount} / {participants.length}
					</span>
				</div>
				<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
					{participants.map((person) => {
						const done = drawnPersonIds.has(person.id);
						const isCurrent = !allRevealed && currentPersonId === person.id;
						return (
							<button
								key={person.id}
								type="button"
								disabled={done}
								onClick={() => setCurrentPersonId(person.id)}
								className={cn(
									"flex items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
									isCurrent
										? "border-primary bg-primary/10 font-medium text-primary"
										: done
											? "border-border/50 bg-muted/50 text-muted-foreground"
											: "border-border/80 bg-background text-foreground hover:border-primary-hover hover:bg-accent/50",
								)}
							>
								<span className="truncate">{person.name}</span>
								{done ? (
									<Check {...iconProps(14, "shrink-0 text-success")} />
								) : isCurrent ? (
									<span className="size-1.5 shrink-0 rounded-full bg-primary" />
								) : null}
							</button>
						);
					})}
				</div>
			</div>

			{/* 8 张翻牌网格 */}
			<div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
				{deck.map((slot) => {
					const isRevealed = slot.revealedById !== null;
					const lot = lotMap.get(slot.lotId);
					const owner = slot.revealedById
						? participantMap.get(slot.revealedById)
						: undefined;
					const isAccent = isRevealed && Boolean(lot?.accent);

					return (
						<motion.button
							key={slot.slotIndex}
							type="button"
							disabled={isRevealed || allRevealed}
							whileHover={!isRevealed && !allRevealed ? { y: -3 } : undefined}
							whileTap={!isRevealed && !allRevealed ? { scale: 0.98 } : undefined}
							onClick={() => handleCardClick(slot.slotIndex)}
							className={cn(
								"group relative flex min-h-36 flex-col justify-between rounded-2xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
								isRevealed
									? isAccent
										? "border-primary bg-primary/10 shadow-soft ring-1 ring-primary/30"
										: "border-border bg-card shadow-soft"
									: "cursor-pointer border-border/80 bg-muted/40 hover:border-primary-hover hover:bg-selected/70",
							)}
						>
							{isRevealed ? (
								<motion.div
									initial={{ opacity: 0, rotateY: -70 }}
									animate={{ opacity: 1, rotateY: 0 }}
									transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
									className="flex h-full flex-col justify-between gap-3"
								>
									<div className="flex items-center justify-between gap-1">
										<span className="font-mono text-muted-foreground text-xs">
											#{String(slot.slotIndex + 1).padStart(2, "0")}
										</span>
										{isAccent ? <Badge tone="accent">焦点签</Badge> : null}
									</div>
									<p
										className={cn(
											"font-semibold text-base leading-snug tracking-tight sm:text-lg",
											isAccent ? "text-primary" : "text-foreground",
										)}
									>
										{lot?.label ?? "—"}
									</p>
									<p className="truncate text-muted-foreground text-xs">
										{owner?.name ?? "—"}
									</p>
								</motion.div>
							) : (
								<div className="flex h-full flex-col items-center justify-center gap-2 text-center">
									<div className="flex size-10 items-center justify-center rounded-full border border-border/80 bg-background text-muted-foreground transition-colors group-hover:border-primary-hover group-hover:text-primary">
										<Sparkles {...iconProps(16)} />
									</div>
									<span className="font-mono font-medium text-muted-foreground text-xs tracking-wider">
										SIGN {String(slot.slotIndex + 1).padStart(2, "0")}
									</span>
								</div>
							)}
						</motion.button>
					);
				})}
			</div>

			{/* 底部操作与签池透明预览 */}
			<div className="flex flex-col gap-3">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<button
						type="button"
						onClick={() => setShowPoolPreview((prev) => !prev)}
						className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-muted-foreground text-xs transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					>
						{showPoolPreview ? (
							<ChevronUp {...iconProps(14)} />
						) : (
							<ChevronDown {...iconProps(14)} />
						)}
						{showPoolPreview ? "收起本轮 8 条签文" : "查看本轮 8 条签文池"}
					</button>
					{revealedCount > 0 ? (
						<Button
							variant="outline"
							size="sm"
							className="rounded-full"
							leftIcon={<RotateCcw {...iconProps(14)} />}
							onClick={onReset}
						>
							重新洗牌
						</Button>
					) : null}
				</div>

				{showPoolPreview ? (
					<div className="flex flex-wrap gap-2 rounded-2xl border border-border/70 bg-card/60 p-4">
						{lots.map((lot) => (
							<Tag key={lot.id} tone={lot.accent ? "accent" : "neutral"} size="sm">
								{lot.label}
							</Tag>
						))}
					</div>
				) : null}
			</div>
		</div>
	);
}
