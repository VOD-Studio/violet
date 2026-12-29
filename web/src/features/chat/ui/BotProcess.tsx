import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { ChevronRight } from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import {
	allBotSources,
	type BotStep,
	formatStepDuration,
	leadingBotStep,
	runningBotStep,
	sourceHost,
	summarizeBotSteps,
} from "../lib/bot-process";
import { AgentCrew } from "./agent/AgentCrew";
import { AgentIcon } from "./agent/AgentIcon";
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

const ROW = "flex min-h-7 max-w-full min-w-0 items-center gap-2 text-start";

/** 一行内容。能展开时整行是按钮，右侧有箭头。 */
function Row({
	children,
	open,
	controls,
	onToggle,
}: {
	children: ReactNode;
	open?: boolean;
	controls?: string;
	onToggle?: () => void;
}) {
	if (!onToggle) return <div className={ROW}>{children}</div>;
	return (
		<button
			type="button"
			aria-expanded={open}
			aria-controls={controls}
			onClick={onToggle}
			className={cn(
				ROW,
				"rounded-md transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
			)}
		>
			{children}
			<ChevronRight
				{...iconProps(
					14,
					cn(
						"shrink-0 transition-transform duration-200 motion-reduce:transition-none",
						open && "rotate-90",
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
				<BotSourceIcon key={host} url={url} className="size-4 ring-2 ring-background" />
			))}
		</span>
	);
}

/** 正在想时的说法，想得越久换得越多。 */
function ThinkingLabel() {
	const turn = Math.floor(useElapsedSeconds() / PHRASE_SECONDS);
	const phrase = THINKING_PHRASES[turn % THINKING_PHRASES.length];
	return (
		<span key={phrase} className="ag-label chat-bot-working min-w-0 truncate">
			{phrase}
		</span>
	);
}

/** 正在做的那件事，换一件时只换文字，小点一直在动。 */
function Working({ step }: { step?: BotStep }) {
	const tool = step?.kind === "tool" ? step : undefined;
	return (
		<>
			<WorkingDots icon={tool ? tool.icon : "think"} />
			{tool ? (
				<span
					key={tool.key}
					className="ag-label chat-bot-working min-w-0 truncate"
				>{`正在${tool.title}${tool.detail ? `：${tool.detail}` : ""}`}</span>
			) : (
				<ThinkingLabel />
			)}
			{/* 与前面的文字同级，key 不能相同，否则换一件事时旧文字会留下 */}
			<Elapsed key={`${tool?.key ?? "think"}:elapsed`} />
		</>
	);
}

function Step({ step }: { step: BotStep }) {
	const running = step.state === "running";
	const thinking = step.kind === "think";
	const detailed =
		(thinking && Boolean(step.text)) || step.sources.length > 0 || step.raw.length > 0;
	const [opened, setOpened] = useState(true);
	const panelID = useId();
	const open = detailed && opened;
	return (
		<>
			<Row
				open={open}
				controls={panelID}
				onToggle={detailed ? () => setOpened(!open) : undefined}
			>
				{running ? (
					<WorkingDots icon={thinking ? "think" : step.icon} />
				) : (
					<AgentIcon
						name={step.state === "failed" ? "failed" : thinking ? "think" : step.icon}
					/>
				)}
				<span className="flex min-w-0 items-baseline gap-2">
					<span className={cn("shrink-0", running && "chat-bot-working")}>
						{thinking ? "想了想" : step.title}
					</span>
					{step.detail && (
						<span className="min-w-0 truncate opacity-75">{step.detail}</span>
					)}
					{step.problem && <span className="shrink-0">（{step.problem}）</span>}
				</span>
				{!open && step.sources.length > 0 && <SiteStack sources={step.sources} />}
				{running ? (
					<Elapsed />
				) : (
					step.ms >= 1000 && (
						<span className="shrink-0 text-xs tabular-nums">
							{formatStepDuration(step.ms)}
						</span>
					)
				)}
			</Row>
			{step.tasks.length > 0 && <AgentCrew tasks={step.tasks} className="pb-1" />}
			{detailed && (
				<Collapse id={panelID} open={open}>
					<div className="ps-6 pb-2 wrap-anywhere">
						{thinking && step.text && <Thought text={step.text} />}
						{step.sources.length > 0 && (
							<BotSourceList sources={step.sources} className="mt-0.5" />
						)}
						{step.raw.map((item) => (
							<div key={item.label} className="mt-1">
								<span className="text-xs">{item.label}</span>
								<pre className="mt-0.5 rounded-lg bg-muted/60 px-2 py-1.5 font-mono text-xs whitespace-pre-wrap">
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
}

/** 回复之前想了什么、查了什么：始终只占一行，进行中写正在做的事，做完换成小结，点开看全部。 */
export function BotProcess({ steps, live, writing }: BotProcessProps) {
	const [expanded, setExpanded] = useState(false);
	const listID = useId();
	const running = live ? runningBotStep(steps) : undefined;
	const busy = live && (!writing || running !== undefined);
	// 只为本次展示中从工作状态切到小结的回复播放入场动画。
	const [startedBusy] = useState(busy);
	const leading = leadingBotStep(steps);
	const only = steps.length === 1 ? steps[0] : undefined;
	// 只做了一件事又没有更多可看时，一行就说完了
	const plain =
		only && !only.text && !only.sources.length && !only.raw.length && !only.tasks.length;
	// 只想过一次时，上面那行已经写明用时，点开直接看内容
	const thought = only?.kind === "think" ? only.text : undefined;
	const crew = busy && !expanded ? running?.tasks : undefined;
	return (
		<div className="w-full min-w-0 text-[13px] leading-5 text-muted-foreground">
			<Row
				open={expanded}
				controls={listID}
				onToggle={
					steps.length === 0 || (plain && !expanded)
						? undefined
						: () => setExpanded(!expanded)
				}
			>
				{busy ? (
					<Working step={running} />
				) : (
					<>
						<AgentIcon
							name={
								leading?.kind === "think"
									? "think"
									: leading?.state === "failed"
										? "failed"
										: leading?.icon
							}
							className={startedBusy ? "ag-swap" : undefined}
						/>
						<span className={cn("min-w-0 truncate", startedBusy && "ag-label")}>
							{summarizeBotSteps(steps)}
							{plain && only.problem && `（${only.problem}）`}
							{plain && only.kind === "tool" && only.ms >= 1000 && (
								<span className="tabular-nums">
									{" "}
									· {formatStepDuration(only.ms)}
								</span>
							)}
						</span>
					</>
				)}
			</Row>
			{crew && crew.length > 0 && <AgentCrew tasks={crew} className="pb-1" />}
			<Collapse id={listID} open={expanded}>
				{thought ? (
					<Thought text={thought} className="ps-6 pt-0.5 pb-2 wrap-anywhere" />
				) : (
					<ol className="flex flex-col pt-0.5 pb-2">
						{steps.map((step) => (
							<li key={step.key} className="min-w-0">
								<Step step={step} />
							</li>
						))}
					</ol>
				)}
			</Collapse>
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
		<div className="w-full min-w-0 text-[13px] leading-5 text-muted-foreground">
			<Row open={open} controls={panelID} onToggle={() => setOpen(!open)}>
				<SiteStack sources={sources} />
				<span className="truncate">{sources.length} 个来源</span>
			</Row>
			<Collapse id={panelID} open={open}>
				<BotSourceList sources={sources} className="mt-1 mb-1" />
			</Collapse>
		</div>
	);
}
