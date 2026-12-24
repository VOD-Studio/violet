import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { ChevronRight } from "lucide-react";
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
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
import { THINKING_LOADERS, ThinkingLoader } from "./agent/ThinkingLoader";
import { BotSourceIcon, BotSourceList } from "./BotSources";

/** 叠在一起的网站图标最多几个。 */
const STACKED_ICONS = 4;
/** 进行中最多列出最近几步，更早的收成一行。 */
const LIVE_STEPS = 4;
/** 同一个思考动画显示多少秒后换下一个。 */
const LOADER_SECONDS = 6;

/** 展开或收起的内容。收起时不占宽度，展开时按 30rem 计算，气泡不会被里面的内容撑宽。 */
function Collapse({ open, id, children }: { open: boolean; id?: string; children: ReactNode }) {
	return (
		<div
			id={id}
			inert={!open}
			className={cn(
				"grid transition-[grid-template-rows,opacity] duration-200 ease-out contain-inline-size motion-reduce:transition-none",
				open
					? "grid-rows-[1fr] [contain-intrinsic-inline-size:30rem]"
					: "grid-rows-[0fr] opacity-0",
			)}
		>
			<div className="min-h-0 overflow-hidden">{children}</div>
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
		<span className="flex shrink-0 -space-x-1.5">
			{sites.slice(0, STACKED_ICONS).map(([host, url]) => (
				<BotSourceIcon key={host} url={url} className="size-5 ring-2 ring-background" />
			))}
		</span>
	);
}

/** 正在写的思考，只留最后三行，跟着新内容往上走；上面还有内容时淡出。 */
function ThoughtTail({ text }: { text: string }) {
	const boxRef = useRef<HTMLDivElement>(null);
	const textRef = useRef<HTMLParagraphElement>(null);
	const [clipped, setClipped] = useState(false);
	// biome-ignore lint/correctness/useExhaustiveDependencies: 内容变长后重新量一次
	useLayoutEffect(() => {
		setClipped((textRef.current?.offsetHeight ?? 0) > (boxRef.current?.clientHeight ?? 0));
	}, [text]);
	return (
		<div
			ref={boxRef}
			className={cn(
				"flex max-h-15 flex-col justify-end overflow-hidden ps-7",
				clipped && "[mask-image:linear-gradient(transparent,#000_1.25rem)]",
			)}
		>
			<p ref={textRef} className="shrink-0 wrap-anywhere whitespace-pre-wrap">
				{text}
			</p>
		</div>
	);
}

/** 正在想：小动画隔一会儿换一个，想得越久话越多。思考与换步骤之间一直是同一行，不会重新开始。 */
function Thinking({ seed, text }: { seed: string; text?: string }) {
	const turn = Math.floor(useElapsedSeconds() / LOADER_SECONDS);
	const [first] = useState(() => [...seed].reduce((sum, c) => sum + c.charCodeAt(0), 0));
	const index = (first + turn) % THINKING_LOADERS.length;
	const label = turn === 0 ? "正在想" : THINKING_LOADERS[index].label;
	const [chosen, setChosen] = useState<boolean>();
	const panelID = useId();
	const open = Boolean(text) && (chosen ?? true);
	return (
		<>
			<Row
				open={open}
				controls={panelID}
				onToggle={text ? () => setChosen(!open) : undefined}
			>
				<ThinkingLoader index={index} className="text-foreground" />
				<span key={label} className="ag-label min-w-0 truncate">
					<span className="chat-bot-working">{label}</span>
				</span>
				<Elapsed />
			</Row>
			<Collapse id={panelID} open={open}>
				<ThoughtTail text={text ?? ""} />
			</Collapse>
		</>
	);
}

function Step({ step, live }: { step: BotStep; live: boolean }) {
	const running = step.state === "running";
	const thinking = step.kind === "think";
	const detailed =
		(thinking && Boolean(step.text)) || step.sources.length > 0 || step.raw.length > 0;
	const [chosen, setChosen] = useState<boolean>();
	const panelID = useId();
	// 进行中只列一行，最后点开小结时一次看到全部
	const open = detailed && (chosen ?? !live);
	return (
		<>
			<Row
				open={open}
				controls={panelID}
				onToggle={detailed ? () => setChosen(!open) : undefined}
			>
				<AgentIcon
					key={step.state}
					name={step.state === "failed" ? "failed" : thinking ? "think" : step.icon}
					running={running}
					className={cn(
						running && "text-foreground",
						step.state === "failed" && "text-warning",
						live && !running && "ag-swap",
					)}
				/>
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
					<div className="ps-7 pb-2 wrap-anywhere">
						{thinking && <p className="whitespace-pre-wrap">{step.text}</p>}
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
	/** 决定从哪个思考动画开始，同一条回复保持不变。 */
	seed: string;
}

/** 回复之前想了什么、查了什么：进行中逐步列出，做完收成一行，点开看全部。 */
export function BotProcess({ steps, live, writing, seed }: BotProcessProps) {
	const [expanded, setExpanded] = useState(false);
	const [earlier, setEarlier] = useState(false);
	const listID = useId();
	const running = live ? runningBotStep(steps) : undefined;
	const busy = live && (!writing || running !== undefined);
	const pondering = busy && (!running || running.kind === "think");
	// 正在想的那段显示在最后一行，不再重复列出
	const listed = steps.filter((step) => !(pondering && step === running));
	const folded = busy && !earlier ? Math.max(0, listed.length - LIVE_STEPS) : 0;
	const leading = leadingBotStep(steps);
	const summary = summarizeBotSteps(steps);
	const only = steps.length === 1 ? steps[0] : undefined;
	// 只做了一件事又没有更多可看时，一行就说完了
	const plain =
		only && !only.text && !only.sources.length && !only.raw.length && !only.tasks.length;
	const line = (
		<>
			<AgentIcon
				name={
					leading?.kind === "think"
						? "think"
						: leading?.state === "failed"
							? "failed"
							: leading?.icon
				}
			/>
			<span className="min-w-0 truncate">
				{summary}
				{plain && only.problem && `（${only.problem}）`}
				{plain && only.kind === "tool" && only.ms >= 1000 && (
					<span className="tabular-nums"> · {formatStepDuration(only.ms)}</span>
				)}
			</span>
		</>
	);
	return (
		<div className="w-full min-w-0 text-[13px] leading-5 text-muted-foreground">
			{!busy && (
				<Row
					open={expanded}
					controls={listID}
					onToggle={plain ? undefined : () => setExpanded(!expanded)}
				>
					{line}
				</Row>
			)}
			<Collapse id={listID} open={busy || expanded}>
				<ol className={cn("flex flex-col", !busy && "pt-0.5 pb-2")}>
					{folded > 0 && (
						<li>
							<Row open={false} onToggle={() => setEarlier(true)}>
								<AgentIcon name="list" />
								<span>前面还有 {folded} 步</span>
							</Row>
						</li>
					)}
					{listed.slice(folded).map((step) => (
						<li key={step.key} className={cn("min-w-0", busy && "ag-row")}>
							<div className="min-w-0 overflow-hidden">
								<Step step={step} live={busy} />
							</div>
						</li>
					))}
					{pondering && (
						<li className="min-w-0">
							<Thinking seed={seed} text={running?.text} />
						</li>
					)}
				</ol>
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
