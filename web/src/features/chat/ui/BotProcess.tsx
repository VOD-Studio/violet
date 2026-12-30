import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { ChevronDown } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import {
	allBotSources,
	type BotStep,
	botStepIcon,
	botStepIcons,
	focusedBotStep,
	formatStepDuration,
	runningBotStep,
	sourceHost,
	summarizeBotSteps,
} from "../lib/bot-process";
import { AgentCrew } from "./agent/AgentCrew";
import { AgentTile } from "./agent/AgentTile";
import { Elapsed, useElapsedSeconds } from "./agent/Elapsed";
import { WorkingDots } from "./agent/WorkingDots";
import { BotSourceIcon, BotSourceList } from "./BotSources";
import { ChatMessageContent } from "./ChatMessageContent";

/** 叠在一起的网站图标最多几个。 */
const STACKED_ICONS = 4;
/** 想得久了依次换的说法，每句显示 {@link PHRASE_SECONDS} 秒。 */
const THINKING_PHRASES = ["正在想", "再想一想", "理一理思路", "换个角度看看"];
const PHRASE_SECONDS = 8;

/** 想的内容，按 Markdown 显示。里面的链接只是提到，不另外列出卡片。 */
function Thought({ text, className }: { text: string; className?: string }) {
	const body = useMemo(() => ({ links: [], linkOnly: false, displayContent: text }), [text]);
	return (
		<ChatMessageContent
			content={text}
			variant="bot"
			separateLinkCards={body}
			className={className}
		/>
	);
}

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

/** 正在做的那件事，换一件时只换图标和文字，用时一直往上走。 */
function Working({ step }: { step?: BotStep }) {
	return (
		<div className={cn(ROW, "h-10.5 gap-2.5")}>
			{step ? (
				<AgentTile key={step.key} name={botStepIcon(step)} size="lg" running />
			) : (
				<WorkingDots />
			)}
			<span className="min-w-0 flex-1 text-[15px] leading-6 font-semibold text-foreground">
				{step?.kind === "tool" ? (
					<span key={step.key} className="ag-label block truncate">
						正在{step.title}
					</span>
				) : (
					<ThinkingLabel />
				)}
			</span>
			<Elapsed className="text-[13px]" />
		</div>
	);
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
}

function Step({ step, expandThinking = false }: StepProps) {
	const running = step.state === "running";
	const thinking = step.kind === "think";
	const detailed =
		(thinking && Boolean(step.text)) ||
		step.sources.length > 0 ||
		step.tasks.length > 0 ||
		step.raw.length > 0;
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
				<AgentTile name={botStepIcon(step)} running={running} />
				<span className="flex min-w-0 flex-1 items-baseline gap-2">
					<span className="shrink-0 text-sm font-semibold text-foreground">
						{thinking ? "想了想" : step.title}
					</span>
					{step.detail && <span className="min-w-0 truncate">{step.detail}</span>}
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
					<div className="ps-3 pe-2 pb-3 pt-0.5 wrap-anywhere sm:ps-12">
						{thinking && step.text && (
							<Thought text={step.text} className="text-sm text-muted-foreground" />
						)}
						{step.tasks.length > 0 && <AgentCrew tasks={step.tasks} />}
						{step.sources.length > 0 && <BotSourceList sources={step.sources} />}
						{step.raw.map((item) => (
							<div key={item.label} className="mt-1">
								<span className="text-xs">{item.label}</span>
								<pre className="mt-0.5 rounded-[13px] bg-(--chat-quote,var(--secondary)) px-3 py-2 font-mono text-xs whitespace-pre-wrap">
									{item.value}
								</pre>
							</div>
						))}
					</div>
				</Collapse>
			)}
		</>
	);
}

/** 生成过程的数据。 */
export interface BotProcessProps {
	steps: BotStep[];
	/** 还在生成。 */
	live: boolean;
	/** 正文已经开始写。 */
	writing: boolean;
	/** 默认展开思考过程。 */
	expandThinking?: boolean;
}

/**
 * 回复之前想了什么、查了什么。写正文之前只有一格「眼下」，看得见正在做的事；
 * 开始写以后换成一行小结，点开看全部。
 */
export function BotProcess({ steps, live, writing, expandThinking = false }: BotProcessProps) {
	const [chosen, setChosen] = useState<boolean>();
	const expanded =
		chosen ??
		(expandThinking && steps.some((step) => step.kind === "think" && Boolean(step.text)));
	const listID = useId();
	const running = live ? runningBotStep(steps) : undefined;
	const busy = live && !writing;
	const only = steps.length === 1 ? steps[0] : undefined;
	// 只做了一件事又没有更多可看时，一行就说完了
	const plain =
		only && !only.text && !only.sources.length && !only.raw.length && !only.tasks.length;
	// 只想过一次时，上面那行已经写明用时，点开直接看内容
	const thought = only?.kind === "think" ? only.text : undefined;
	return (
		<div className="w-full min-w-0 text-[13px] leading-5 text-muted-foreground">
			{busy ? (
				<Working step={running} />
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
							{/* 边写边又去做别的事时，不把正文往下顶，只在这一行说 */}
							{running?.kind === "tool"
								? `正在${running.title}`
								: summarizeBotSteps(steps)}
							{plain && only.problem && `（${only.problem}）`}
							{plain && only.kind === "tool" && only.ms >= 1000 && (
								<>，{formatStepDuration(only.ms)}</>
							)}
						</span>
					</Row>
				)
			)}
			<Stage step={busy ? focusedBotStep(steps) : undefined} />
			{!busy && (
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
									<Step step={step} expandThinking={expandThinking} />
								</li>
							))}
						</ol>
					)}
				</Collapse>
			)}
		</div>
	);
}

/** 回复下面的来源：叠在一起的网站图标和总数，点开列出全部。没有来源时不显示。 */
export function BotSourceStack({ steps }: Pick<BotProcessProps, "steps">) {
	const [open, setOpen] = useState(false);
	const panelID = useId();
	const sources = allBotSources(steps);
	if (sources.length === 0) return null;
	return (
		<div className="mt-1.5 w-full min-w-0 text-[13px] leading-5 text-muted-foreground">
			<Row
				open={open}
				controls={panelID}
				onToggle={() => setOpen(!open)}
				className="-mx-1.5 min-h-8.5 w-fit! max-w-full gap-2 rounded-xl px-1.5"
			>
				<SiteStack sources={sources} />
				<span className="truncate">{sources.length} 个来源</span>
			</Row>
			<Collapse id={panelID} open={open}>
				<BotSourceList sources={sources} className="mt-1" />
			</Collapse>
		</div>
	);
}
