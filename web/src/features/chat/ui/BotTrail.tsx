import { cn } from "cn";
import { type ReactNode, type RefObject, useRef, useState } from "react";
import { useMessageActions } from "../hooks/use-message-actions";
import { UNFOLD_ROW, useUnfold } from "../hooks/use-unfold";
import { type BotStep, botUsage, formatStepDuration, isBotReplyActive } from "../lib/bot-process";
import type { ChatMessage } from "../model/types";
import { hasStepBody } from "./agent/StepBody";
import { Thought } from "./agent/Thought";
import { BotSiteStack } from "./BotSources";

export interface UnfoldProps {
	open: boolean;
	/** 点的那一行，展开时它留在原处。 */
	line: RefObject<HTMLElement | null>;
	children: ReactNode;
}

/** 在一行下面展开一块内容，从上往下露出来，收起时原路退回。 */
export function Unfold({ open, line, children }: UnfoldProps) {
	const ref = useRef<HTMLDivElement>(null);
	const present = useUnfold({ open, panel: ref, line });
	if (!present) return null;
	return (
		<div className={cn("relative", !open && "h-0")} inert={!open}>
			<div ref={ref} className="relative">
				{children}
			</div>
		</div>
	);
}

/** 每一步前面的一道细光，搭在竖线上。 */
function Glint({ tone = "step" }: { tone?: "step" | "thought" | "failed" | "end" }) {
	const small = tone === "thought" || tone === "end";
	return (
		<i
			aria-hidden="true"
			className={cn(
				"relative shrink-0 rounded-[50%]",
				small
					? "mt-2.25 mr-0.25 ml-0.5 h-0.75 w-2.25"
					: "mt-2.25 -mr-0.25 h-[3.5px] w-3.25",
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

/** 收起时露出两行，像素。 */
const PEEK = 42;

/** 想过的一段。先露两行，点开看全。 */
function ThoughtRow({ step }: { step: BotStep }) {
	const [whole, setWhole] = useState(false);
	const rowRef = useRef<HTMLDivElement>(null);
	const textRef = useRef<HTMLDivElement>(null);
	const expanded = useUnfold({ open: whole, panel: textRef, line: rowRef, peek: PEEK });
	return (
		<div ref={rowRef} className={ROW} {...{ [UNFOLD_ROW]: "" }}>
			<Glint tone="thought" />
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
					whole ? "relative" : "pointer-events-none max-h-10.5 [&_a]:text-inherit",
					!expanded && "overflow-hidden",
				)}
				inert={!whole}
			>
				<div ref={textRef}>{step.text ? <Thought text={step.text} /> : "想了想"}</div>
			</div>
			<Took ms={step.ms} />
		</div>
	);
}

/** 用过的一个功能：做了什么、对什么做的、有没有做成。点了放大看。 */
function ToolRow({ step, onOpen }: { step: BotStep; onOpen?: () => void }) {
	const content = (
		<>
			<Glint tone={step.state === "failed" ? "failed" : "step"} />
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
				{step.state === "failed" && (
					<span className="shrink-0 font-medium text-(--lake-coral)">没做成</span>
				)}
				{step.problem && <span className="w-full text-[13px]">{step.problem}</span>}
			</span>
			<Took ms={step.ms} />
		</>
	);
	if (!onOpen) {
		return (
			<div className={ROW} {...{ [UNFOLD_ROW]: "" }}>
				{content}
			</div>
		);
	}
	return (
		<button
			type="button"
			{...{ [UNFOLD_ROW]: "" }}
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
					<p {...{ [UNFOLD_ROW]: "" }} className={cn(ROW, "text-[12.5px] tabular-nums")}>
						<Glint tone="end" />
						{usage}
					</p>
				)}
			</div>
		</div>
	);
}
