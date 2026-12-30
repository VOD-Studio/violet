import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { ChevronDown, Square } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { useStopBotReply } from "../api/message-tools";
import { useMessageActions } from "../hooks/use-message-actions";
import {
	allBotSources,
	type BotStep,
	botStepIcon,
	botStepIcons,
	botUsage,
	focusedBotStep,
	formatStepDuration,
	runningBotStep,
	sourceHost,
	summarizeBotSteps,
} from "../lib/bot-process";
import type { ChatMessage } from "../model/types";
import { AgentCrew } from "./agent/AgentCrew";
import { AgentPlan } from "./agent/AgentPlan";
import { MoreButton, TerminalBlock, TerminalLines } from "./agent/AgentTerminal";
import { AgentTile } from "./agent/AgentTile";
import { Elapsed, useElapsedSeconds } from "./agent/Elapsed";
import { hasStepBody, StepBody } from "./agent/StepBody";
import { Thought } from "./agent/Thought";
import { WorkingDots } from "./agent/WorkingDots";
import { BotSourceIcon } from "./BotSources";

/** 叠在一起的网站图标最多几个。 */
const STACKED_ICONS = 4;
/** 想得久了依次换的说法，每句显示 {@link PHRASE_SECONDS} 秒。 */
const THINKING_PHRASES = ["正在想", "再想一想", "理一理思路", "换个角度看看"];
const PHRASE_SECONDS = 8;

/**
 * 展开或收起的内容。
 * 收起动画期间保持 30rem 固有宽度，防止文字按极窄列换行导致滚动高度暴涨；
 * 完全收起后切换为隐藏，不占高度也不撑宽气泡。
 */
function Collapse({ open, id, children }: { open: boolean; id?: string; children: ReactNode }) {
	const [prevOpen, setPrevOpen] = useState(open);
	const [settling, setSettling] = useState(false);
	if (prevOpen !== open) {
		setPrevOpen(open);
		setSettling(!open);
	}
	useEffect(() => {
		if (!settling) return;
		const timer = window.setTimeout(() => setSettling(false), 240);
		return () => window.clearTimeout(timer);
	}, [settling]);
	const active = open || settling;
	return (
		<div
			id={id}
			inert={!open}
			onTransitionEnd={(event) => {
				if (event.target === event.currentTarget && !open) setSettling(false);
			}}
			className={cn(
				"grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
				active
					? "contain-inline-size [contain-intrinsic-inline-size:30rem]"
					: "contain-size",
				open ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0",
			)}
		>
			<div className={cn("min-h-0 overflow-hidden", !active && "hidden")}>{children}</div>
		</div>
	);
}

const ROW = "flex w-full min-w-0 items-center text-start";
/** 小结和来源这两种单独成行的底色。 */
const SUMMARY =
	"min-h-10.5 gap-2.5 rounded-[15px] bg-(--chat-quote,var(--secondary)) pe-2.5 ps-1.5 text-sm";
const STEP = "min-h-11 gap-2.5 rounded-[14px] pe-2.5 ps-1.5 py-1";

/** 一行内容。能展开时整行是按钮，右侧有箭头。 */
function Row({
	children,
	open,
	controls,
	onToggle,
	className,
}: {
	children: ReactNode;
	open?: boolean;
	controls?: string;
	onToggle?: () => void;
	className?: string;
}) {
	if (!onToggle) return <div className={cn(ROW, className)}>{children}</div>;
	return (
		<button
			type="button"
			aria-expanded={open}
			aria-controls={controls}
			onClick={onToggle}
			className={cn(
				ROW,
				className,
				"transition-colors hover:bg-(--chat-quote,var(--secondary)) hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
			)}
		>
			{children}
			<ChevronDown
				{...iconProps(
					16,
					cn(
						"shrink-0 opacity-70 transition-transform duration-200 motion-reduce:transition-none",
						open && "rotate-180",
					),
				)}
				aria-hidden
			/>
		</button>
	);
}

/** 来源网站的图标叠成一摞。 */
function SiteStack({ sources }: { sources: BotStep["sources"] }) {
	const sites = [
		...new Map(sources.map((source) => [sourceHost(source.url), source.url])).entries(),
	];
	return (
		<span className="flex shrink-0 -space-x-1">
			{sites.slice(0, STACKED_ICONS).map(([host, url]) => (
				<BotSourceIcon key={host} url={url} className="ring-2 ring-(--lake-bubble)" />
			))}
		</span>
	);
}

/** 正在想时的说法，想得越久换得越多。 */
function ThinkingLabel() {
	const turn = Math.floor(useElapsedSeconds() / PHRASE_SECONDS);
	const phrase = THINKING_PHRASES[turn % THINKING_PHRASES.length];
	return (
		<span key={phrase} className="ag-label block truncate">
			{phrase}
		</span>
	);
}

interface WorkingProps {
	step?: BotStep;
	/** 正文已经开始写。 */
	writing: boolean;
	/** 等着同意一件事。 */
	waiting: boolean;
	/** 能让它停下的那条回复，省略时没有停下按钮。 */
	stoppable?: ChatMessage;
}

function StopButton({ message }: { message: ChatMessage }) {
	const stop = useStopBotReply(message);
	return (
		<button
			type="button"
			aria-label="停下"
			disabled={stop.isPending || stop.isSuccess}
			onClick={() => stop.mutate()}
			className="relative grid size-9 shrink-0 place-items-center rounded-full bg-(--chat-quote,var(--secondary)) transition-colors after:absolute after:-inset-1 enabled:hover:bg-selected enabled:hover:text-foreground disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-ring"
		>
			<Square {...iconProps(14, "size-2.5! fill-current")} aria-hidden />
		</button>
	);
}

/** 正在做的那件事，换一件时只换图标和文字，用时一直往上走，停下按钮始终是同一个。 */
function Working({ step, writing, waiting, stoppable }: WorkingProps) {
	const doing = waiting
		? { key: "ask", icon: "ask", label: "等你点头" }
		: step?.kind === "tool" || (step && !writing)
			? {
					key: step.key,
					icon: botStepIcon(step),
					label: step.kind === "tool" ? `正在${step.title}` : undefined,
				}
			: writing
				? { key: "write", icon: "write", label: "正在写" }
				: undefined;
	return (
		<div className={cn(ROW, "h-10.5 gap-2.5")}>
			{doing ? (
				<AgentTile key={doing.key} name={doing.icon} size="lg" running />
			) : (
				<WorkingDots />
			)}
			<span className="min-w-0 flex-1 text-[15px] leading-6 font-semibold text-foreground">
				{doing?.label ? (
					<span key={doing.key} className="ag-label block truncate">
						{doing.label}
					</span>
				) : (
					<ThinkingLabel />
				)}
			</span>
			<Elapsed className="text-[13px]" />
			{stoppable && <StopButton message={stoppable} />}
		</div>
	);
}

/** 一屏放得下的几行：最新的贴着底边，上面淡出。 */
function TerminalGlimpse({ children }: { children: ReactNode }) {
	return (
		<TerminalBlock className="relative flex h-full flex-col justify-end py-2.25 text-xs leading-[1.6]">
			<div className="min-h-17 shrink-0">{children}</div>
			<span
				aria-hidden="true"
				className="absolute inset-x-0 top-0 h-6.5 bg-linear-to-b from-(--ag-term) from-30% to-transparent"
			/>
		</TerminalBlock>
	);
}

/** 那一格里最多放得下几行，再多的不渲染。 */
const GLIMPSE_LINES = 6;

/** 正在改的文件，最后一个文件的最后几行。 */
function DiffGlimpse({ step }: { step: BotStep }) {
	const file = step.files[step.files.length - 1];
	const lines = file.diff?.replace(/\n+$/, "").split("\n") ?? [];
	return (
		<TerminalGlimpse>
			<p className="truncate text-(--ag-term-dim)">{file.path}</p>
			{lines.slice(-GLIMPSE_LINES).map((line, index) => (
				<p
					key={index}
					className={cn(
						"min-h-[1lh] truncate whitespace-pre",
						line[0] === "+" && "text-(--ag-term-good)",
						line[0] === "-" && "text-(--ag-term-bad)",
					)}
				>
					{line}
				</p>
			))}
		</TerminalGlimpse>
	);
}

/** 计划放不下时从正在做的前一项开始看。 */
function PlanGlimpse({ step: { plan } }: { step: BotStep }) {
	const shown = 4;
	const at = plan.findIndex(({ status }) => status !== "completed");
	const from = Math.max(0, Math.min((at < 0 ? plan.length : at) - 1, plan.length - shown));
	return <AgentPlan dense plan={plan.slice(from, from + shown)} />;
}

/** 眼下这一步看得见的内容：想到哪了、在查什么、找到了哪些网站、谁在分头做。 */
function Glimpse({ step }: { step: BotStep }) {
	if (step.kind === "think") {
		return (
			<div
				inert
				className="flex h-full flex-col justify-end overflow-hidden mask-t-from-[calc(100%-1.875rem)]"
			>
				<Thought
					text={step.text ?? ""}
					className="min-h-17 shrink-0 text-sm wrap-anywhere text-muted-foreground"
				/>
			</div>
		);
	}
	if (step.tasks.length > 0) return <AgentCrew tasks={step.tasks} limit={3} />;
	if (step.plan.length > 0) return <PlanGlimpse step={step} />;
	if (step.files.length > 0) return <DiffGlimpse step={step} />;
	if (step.output) {
		return (
			<TerminalGlimpse>
				<TerminalLines
					clip
					command={step.detail}
					lines={step.output.slice(-GLIMPSE_LINES)}
				/>
			</TerminalGlimpse>
		);
	}
	const sites = [
		...new Map(step.sources.map((source) => [sourceHost(source.url), source.url])).entries(),
	];
	return (
		<>
			{step.detail && (
				<p className="flex h-9 w-fit max-w-full items-center rounded-full bg-(--chat-quote,var(--secondary)) px-3.5 text-sm text-foreground">
					<span className="truncate">{step.detail}</span>
				</p>
			)}
			{sites.length > 0 && (
				<p className="mt-2 flex h-8 gap-1.5 overflow-hidden mask-r-from-[calc(100%-1.5rem)]">
					{sites.slice(0, STACKED_ICONS).map(([host, url]) => (
						<span
							key={host}
							className="ag-label flex shrink-0 items-center gap-1.5 rounded-full bg-(--chat-quote,var(--secondary)) pe-3 ps-1.5 text-[13px]"
						>
							<BotSourceIcon url={url} />
							{host}
						</span>
					))}
				</p>
			)}
		</>
	);
}

/**
 * 进行中那一格。高度固定，里面换什么都不会把下面的消息顶来顶去；
 * 开始写正文后收起，`step` 为空表示收起。
 */
function Stage({ step }: { step?: BotStep }) {
	const reducedMotion = useReducedMotion();
	return (
		<div
			className={cn(
				"overflow-hidden transition-[height] duration-300 ease-out motion-reduce:transition-none",
				step ? "h-24.5" : "h-0",
			)}
		>
			<div className="relative mt-2 h-21.5">
				<AnimatePresence initial={false}>
					{step && (
						<motion.div
							key={step.key}
							className="absolute inset-0 overflow-hidden"
							initial={{ opacity: 0, y: reducedMotion ? 0 : 22 }}
							animate={{ opacity: 1, y: 0 }}
							exit={{ opacity: 0, y: reducedMotion ? 0 : -22 }}
							transition={{ duration: 0.22, ease: "easeOut" }}
						>
							<Glimpse step={step} />
						</motion.div>
					)}
				</AnimatePresence>
			</div>
		</div>
	);
}

/** 一步的数据。 */
interface StepProps {
	step: BotStep;
	/** 是一段思考时默认展开。 */
	expandThinking?: boolean;
	/** 放大看这一步。 */
	onMore?: () => void;
}

function Step({ step, expandThinking = false, onMore }: StepProps) {
	const running = step.state === "running";
	const thinking = step.kind === "think";
	const detailed = hasStepBody(step);
	// 没点过之前跟着后台的设置走
	const [chosen, setChosen] = useState<boolean>();
	const panelID = useId();
	const open = detailed && (chosen ?? (thinking && expandThinking));
	return (
		<>
			<Row
				open={open}
				controls={panelID}
				onToggle={detailed ? () => setChosen(!open) : undefined}
				className={STEP}
			>
				<AgentTile
					name={botStepIcon(step)}
					failed={step.state === "failed"}
					running={running}
				/>
				<span className="flex min-w-0 flex-1 items-baseline gap-2">
					<span className="shrink-0 text-sm font-semibold text-foreground">
						{thinking ? "想了想" : step.title}
					</span>
					{step.detail && (
						<span
							className={cn(
								"min-w-0 truncate max-sm:hidden",
								step.output && "font-mono text-[12.5px]",
							)}
						>
							{step.detail}
						</span>
					)}
					{step.problem && (
						<span className="shrink-0 text-destructive">（{step.problem}）</span>
					)}
				</span>
				{!open && step.sources.length > 0 && <SiteStack sources={step.sources} />}
				{running ? (
					<Elapsed />
				) : (
					step.ms >= 1000 && (
						<span className="shrink-0 tabular-nums">{formatStepDuration(step.ms)}</span>
					)
				)}
			</Row>
			{detailed && (
				<Collapse id={panelID} open={open}>
					<div className="grid gap-2 ps-2 pe-2 pb-3 pt-0.5 wrap-anywhere sm:ps-11.75">
						<StepBody step={step} onMore={onMore} />
					</div>
				</Collapse>
			)}
		</>
	);
}

/** 生成过程的数据。 */
export interface BotProcessProps {
	message: ChatMessage;
	steps: BotStep[];
	/** 还在生成。 */
	live: boolean;
	/** 正文已经开始写。 */
	writing: boolean;
	/** 有停下按钮。 */
	canStop?: boolean;
}

/**
 * 回复之前想了什么、查了什么。写的时候一行说正在做什么，下面一格「眼下」看得见它在看什么；
 * 写完换成一行小结，点开看全部。
 */
export function BotProcess({ message, steps, live, writing, canStop = false }: BotProcessProps) {
	const reply = message.bot_reply;
	const expandThinking = reply?.thinking_default_expanded ?? false;
	const openWork = useMessageActions()?.openWork;
	const [chosen, setChosen] = useState<boolean>();
	const expanded =
		chosen ??
		(expandThinking && steps.some((step) => step.kind === "think" && Boolean(step.text)));
	const listID = useId();
	const waiting = live && Boolean(reply?.approval);
	const only = steps.length === 1 ? steps[0] : undefined;
	const usage = reply ? botUsage(reply) : "";
	// 只做了一件事又没有更多可看时，一行就说完了
	const plain = only && !hasStepBody(only) && !usage;
	// 只想过一次时，上面那行已经写明用时，点开直接看内容
	const thought = only?.kind === "think" ? only.text : undefined;
	return (
		<div className="w-full min-w-0 text-[13px] leading-5 text-muted-foreground">
			{live ? (
				<Working
					step={runningBotStep(steps)}
					writing={writing}
					waiting={waiting}
					stoppable={canStop ? message : undefined}
				/>
			) : (
				steps.length > 0 && (
					<Row
						open={expanded}
						controls={listID}
						onToggle={plain && !expanded ? undefined : () => setChosen(!expanded)}
						className={SUMMARY}
					>
						<span className="flex shrink-0 gap-0.75">
							{botStepIcons(steps).map((icon) => (
								<AgentTile key={icon} name={icon} size="sm" />
							))}
						</span>
						<span className="min-w-0 flex-1 truncate tabular-nums">
							{summarizeBotSteps(steps)}
							{plain && only.problem && `（${only.problem}）`}
							{plain && only.kind === "tool" && only.ms >= 1000 && (
								<>，{formatStepDuration(only.ms)}</>
							)}
						</span>
					</Row>
				)
			)}
			<Stage step={live && !writing && !waiting ? focusedBotStep(steps) : undefined} />
			{!live && steps.length > 0 && (
				<Collapse id={listID} open={expanded}>
					{thought ? (
						<Thought
							text={thought}
							className="px-2 pt-2 pb-1 text-sm wrap-anywhere text-muted-foreground"
						/>
					) : (
						<ol className="flex flex-col pt-1.5">
							{steps.map((step) => (
								<li key={step.key} className="min-w-0">
									<Step
										step={step}
										expandThinking={expandThinking}
										onMore={
											openWork &&
											(() => openWork(message, { step: step.key }))
										}
									/>
								</li>
							))}
						</ol>
					)}
					{(usage || openWork) && (
						<div className="flex items-center gap-3 ps-2 pe-2.5 pt-1.5 pb-0.5 tabular-nums">
							<span className="min-w-0 flex-1 truncate">{usage}</span>
							{openWork && (
								<MoreButton onClick={() => openWork(message)}>放大看</MoreButton>
							)}
						</div>
					)}
				</Collapse>
			)}
		</div>
	);
}

export interface BotSourceStackProps {
	steps: BotStep[];
	/** 看全部来源，省略时只显示有几处。 */
	onOpen?: () => void;
}

/** 回复下面的出处：叠在一起的网站图标和总数。没有来源时不显示。 */
export function BotSourceStack({ steps, onOpen }: BotSourceStackProps) {
	const sources = allBotSources(steps);
	if (sources.length === 0) return null;
	const content = (
		<>
			<SiteStack sources={sources} />
			<span className="truncate">{sources.length} 处出处</span>
		</>
	);
	const row =
		"mt-2 -ms-1.5 flex h-8.5 max-w-full items-center gap-2 px-1.5 text-[13px] text-muted-foreground";
	if (!onOpen) return <p className={row}>{content}</p>;
	return (
		<button
			type="button"
			onClick={onOpen}
			className={cn(
				row,
				"rounded-xl transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
			)}
		>
			{content}
		</button>
	);
}
