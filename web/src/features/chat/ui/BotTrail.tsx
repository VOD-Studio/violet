import { type SpringTarget, springSet, springStop, springTo } from "@shared/lib/spring";
import { cn } from "cn";
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { useMessageActions } from "../hooks/use-message-actions";
import { type BotStep, botUsage, formatStepDuration, isBotReplyActive } from "../lib/bot-process";
import { MAKE_ROOM } from "../lib/timeline-motion";
import type { ChatMessage } from "../model/types";
import { hasStepBody } from "./agent/StepBody";
import { Thought } from "./agent/Thought";
import { BotSiteStack } from "./BotSources";

interface Unfolding extends SpringTarget {
	shown: number;
}

export interface UnfoldProps {
	open: boolean;
	/** 点的那一行，展开时它留在原处。 */
	line: RefObject<HTMLElement | null>;
	children: ReactNode;
}

/**
 * 在一行下面展开一块内容。底板和字从上往下一起露出来，收起时原路退回。
 *
 * @remarks 占的高度一步到位，下面的消息由列表用同一根弹簧让开，两边的边缘始终对齐。
 */
export function Unfold({ open, line, children }: UnfoldProps) {
	const ref = useRef<HTMLDivElement>(null);
	const spring = useRef<Unfolding | null>(null);
	const settle = useRef<() => void>(undefined);
	const actions = useMessageActions();
	const actionsRef = useRef(actions);
	actionsRef.current = actions;
	const [mounted, setMounted] = useState(open);
	const shownOnce = useRef(open);
	if (open && !mounted) setMounted(true);

	useLayoutEffect(() => {
		if (open === shownOnce.current) return;
		shownOnce.current = open;
		const panel = ref.current;
		if (!panel) return;
		const full = panel.scrollHeight;
		const target: Unfolding = spring.current ?? { shown: open ? 0 : full, paint: () => {} };
		spring.current = target;
		target.paint = () => {
			const rest = full - target.shown;
			// 底板的边是虚的，比内容大出一圈
			panel.style.clipPath = `inset(-12px -14px ${Math.max(-12, rest).toFixed(1)}px)`;
		};
		if (open) {
			if (line.current) actionsRef.current?.makeRoom(line.current, panel);
		}
		target.paint();
		// 列表要等这一帧排好版才开始让位，晚一帧起步才能对齐
		const frame = requestAnimationFrame(() =>
			springTo(target, "shown", open ? full : 0, { ...MAKE_ROOM, onDone: finish }),
		);
		const finish = () => {
			cancelAnimationFrame(frame);
			springStop(target);
			springSet(target, "shown", open ? full : 0);
			spring.current = null;
			settle.current = undefined;
			panel.style.clipPath = "";
			if (!open) setMounted(false);
		};
		settle.current = finish;
		return () => cancelAnimationFrame(frame);
	}, [open, line]);

	useLayoutEffect(
		() => () => {
			if (spring.current) springStop(spring.current);
		},
		[],
	);

	if (!mounted) return null;
	return (
		<div className={cn("relative", !open && "h-0")} inert={!open}>
			<div ref={ref}>{children}</div>
		</div>
	);
}

/** 一串水滴里的一颗。 */
function Bead({ tone = "step" }: { tone?: "step" | "thought" | "failed" | "end" }) {
	return (
		<i
			aria-hidden="true"
			className={cn(
				"relative shrink-0 rounded-full",
				tone === "step" || tone === "failed"
					? "mt-1.5 ml-0.5 size-2.5"
					: "mt-2 mr-0.5 ml-1 size-1.5",
				tone === "failed" ? "bg-(--lake-coral)" : "bg-(--lake-deep)",
				tone === "end" && "opacity-45",
			)}
		/>
	);
}

function Took({ ms }: { ms: number }) {
	if (ms < 1000) return null;
	return (
		<span className="shrink-0 text-[12.5px] leading-[1.3125rem] tabular-nums">
			{formatStepDuration(ms)}
		</span>
	);
}

const ROW = "relative flex w-full gap-2.75 py-1.25 text-start leading-normal";

/** 想过的一段。先露两行，点开看全。 */
function ThoughtRow({ step }: { step: BotStep }) {
	const [whole, setWhole] = useState(false);
	return (
		<div className={ROW}>
			<Bead tone="thought" />
			{step.text ? (
				<button
					type="button"
					aria-expanded={whole}
					aria-label={whole ? "收起想的内容" : "看全想的内容"}
					onClick={() => setWhole(!whole)}
					className="absolute inset-0 rounded-lg focus-visible:outline-2 focus-visible:outline-ring"
				/>
			) : null}
			<div
				className={cn(
					"min-w-0 flex-1 wrap-anywhere",
					whole
						? "relative"
						: "pointer-events-none max-h-10.5 overflow-hidden [&_a]:text-inherit",
				)}
				inert={!whole}
			>
				{step.text ? <Thought text={step.text} /> : "想了想"}
			</div>
			<Took ms={step.ms} />
		</div>
	);
}

/** 用过的一个功能：做了什么、对什么做的、有没有做成。点了放大看。 */
function ToolRow({ step, onOpen }: { step: BotStep; onOpen?: () => void }) {
	const content = (
		<>
			<Bead tone={step.state === "failed" ? "failed" : "step"} />
			<span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.25 gap-y-0.25 wrap-anywhere">
				<b className="font-semibold text-foreground">{step.title}</b>
				{step.detail && (
					<span className={cn("min-w-0", step.output && "font-mono text-[12.5px]")}>
						{step.detail}
					</span>
				)}
				{step.files.map((file) => (
					<span key={file.path} className="font-mono text-[12.5px]">
						{file.path.split("/").at(-1)}{" "}
						<span className="text-(--lake-name-1)">+{file.added}</span>{" "}
						<span className="text-(--lake-coral)">−{file.removed}</span>
					</span>
				))}
				{step.plan.length > 0 && <span>{step.plan.length} 步</span>}
				{step.tasks.length > 0 && <span>{step.tasks.length} 个帮手</span>}
				{step.sources.length > 0 && <BotSiteStack sources={step.sources} limit={3} />}
				{step.problem && (
					<span className="font-medium text-(--lake-coral)">（{step.problem}）</span>
				)}
			</span>
			<Took ms={step.ms} />
		</>
	);
	if (!onOpen) return <div className={ROW}>{content}</div>;
	return (
		<button
			type="button"
			onClick={onOpen}
			className={cn(
				ROW,
				"rounded-lg transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
			)}
		>
			{content}
		</button>
	);
}

export interface BotTrailProps {
	message: ChatMessage;
	steps: BotStep[];
}

/** 做过的每一步，直接写在背景上，一串水滴连着。 */
export function BotTrail({ message, steps }: BotTrailProps) {
	const openWork = useMessageActions()?.openWork;
	const reply = message.bot_reply;
	const usage = reply && !isBotReplyActive(reply) ? botUsage(reply) : "";
	return (
		<div className="pt-1 pb-2">
			<div className="relative max-w-140 rounded-2xl bg-(--lake-calm-deep) pt-0.75 pb-1.25 pl-3 text-sm text-muted-foreground shadow-[0_0_12px_8px_var(--lake-calm-deep)]">
				<i
					aria-hidden="true"
					className="absolute top-3.5 bottom-4 left-4.5 w-0.5 rounded-full bg-(--lake-deep) opacity-20"
				/>
				<ol>
					{steps.map((step) => (
						<li key={step.key}>
							{step.kind === "think" ? (
								<ThoughtRow step={step} />
							) : (
								<ToolRow
									step={step}
									onOpen={
										openWork && hasStepBody(step)
											? () => openWork(message, { step: step.key })
											: undefined
									}
								/>
							)}
						</li>
					))}
				</ol>
				{usage && (
					<p className={cn(ROW, "text-[12.5px] tabular-nums")}>
						<Bead tone="end" />
						{usage}
					</p>
				)}
			</div>
		</div>
	);
}
