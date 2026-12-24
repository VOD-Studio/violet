import { iconProps } from "@violet/ui";
import { cn } from "cn";
import {
	AudioLines,
	Bookmark,
	BookOpen,
	Bot,
	ChartNoAxesColumn,
	Check,
	ChevronRight,
	CircleAlert,
	Clock,
	FileText,
	Globe,
	Image,
	Lightbulb,
	ListTodo,
	LoaderCircle,
	type LucideIcon,
	MessagesSquare,
	Music,
	PenLine,
	Search,
} from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import {
	allBotSources,
	type BotStep,
	leadingBotStep,
	sourceHost,
	summarizeBotSteps,
} from "../lib/bot-process";
import { BotSourceIcon, BotSourceList } from "./BotSources";

/** 键与 MofuBot 接入协议里步骤的 icon 相同。 */
const STEP_ICONS: Record<string, LucideIcon> = {
	search: Search,
	web: Globe,
	read: BookOpen,
	memory: Bookmark,
	chat: MessagesSquare,
	file: FileText,
	list: ListTodo,
	time: Clock,
	usage: ChartNoAxesColumn,
	image: Image,
	music: Music,
	voice: AudioLines,
	write: PenLine,
	agent: Bot,
};

function StepKindIcon({ step, className }: { step: BotStep; className?: string }) {
	const known = Object.hasOwn(STEP_ICONS, step.icon ?? "") ? STEP_ICONS[step.icon ?? ""] : Check;
	const Icon = step.kind === "think" ? Lightbulb : known;
	return <Icon {...iconProps(14, className)} aria-hidden />;
}

function StepIcon({ step }: { step: BotStep }) {
	if (step.state === "running") {
		return (
			<LoaderCircle
				{...iconProps(14, "animate-spin motion-reduce:animate-none")}
				aria-hidden
			/>
		);
	}
	if (step.state === "failed") {
		return <CircleAlert {...iconProps(14, "text-warning")} aria-hidden />;
	}
	return <StepKindIcon step={step} />;
}

function Step({ step }: { step: BotStep }) {
	return (
		<li className="group/step relative flex min-w-0 gap-2 pb-3 last:pb-0">
			<span
				aria-hidden="true"
				className="absolute top-5 bottom-0 left-1.75 w-px bg-border group-last/step:hidden"
			/>
			<span className="flex h-5 w-3.75 shrink-0 items-center justify-center">
				<StepIcon step={step} />
			</span>
			<div className="min-w-0 flex-1 wrap-anywhere">
				{step.kind === "think" ? (
					<p className="whitespace-pre-wrap">
						{step.text || (step.state === "running" ? "正在想…" : "想了想")}
					</p>
				) : (
					<p>
						<span className="text-foreground">{step.title}</span>
						{step.detail && <span className="ms-2">{step.detail}</span>}
						{step.problem && <span>（{step.problem}）</span>}
					</p>
				)}
				{step.sources.length > 0 && (
					<BotSourceList sources={step.sources} className="mt-1.5" />
				)}
				{step.raw.map((item) => (
					<div key={item.label} className="mt-1.5">
						<span className="text-xs">{item.label}</span>
						<pre className="mt-0.5 rounded-lg bg-muted/60 px-2 py-1.5 font-mono text-xs whitespace-pre-wrap">
							{item.value}
						</pre>
					</div>
				))}
			</div>
		</li>
	);
}

interface DisclosureProps {
	/** 按钮上的内容。 */
	label: ReactNode;
	children: ReactNode;
}

/** 一行按钮和它展开的内容。 */
function Disclosure({ label, children }: DisclosureProps) {
	const [open, setOpen] = useState(false);
	const panelID = useId();
	return (
		<div className="w-full min-w-0 text-[13px] leading-5 text-muted-foreground">
			<button
				type="button"
				aria-expanded={open}
				aria-controls={panelID}
				onClick={() => setOpen(!open)}
				className="flex h-7 max-w-full items-center gap-1.5 rounded-md text-start transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
			>
				{label}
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
			{/* 收起时不占宽度，展开时固定按 30rem 计算，气泡不会被里面的内容撑宽 */}
			<div
				id={panelID}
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
		</div>
	);
}

/** 生成过程的数据。 */
export interface BotProcessProps {
	steps: BotStep[];
	/** 还在生成。 */
	live: boolean;
}

/** 回复之前想了什么、查了什么：平时一行，点开看全部。 */
export function BotProcess({ steps, live }: BotProcessProps) {
	const leading = leadingBotStep(steps, live);
	const summary = (
		<span className={cn("min-w-0 truncate", live && "chat-bot-working")}>
			{summarizeBotSteps(steps, live)}
		</span>
	);
	if (!leading) {
		return (
			<p className="flex h-7 items-center gap-1.5 text-[13px] text-muted-foreground">
				<Lightbulb {...iconProps(14, "shrink-0")} aria-hidden />
				{summary}
			</p>
		);
	}
	return (
		<Disclosure
			label={
				<>
					<StepKindIcon step={leading} className="shrink-0" />
					{summary}
				</>
			}
		>
			<ol className="pt-1.5 pb-2">
				{steps.map((step) => (
					<Step key={step.key} step={step} />
				))}
			</ol>
		</Disclosure>
	);
}

/** 叠在一起的网站图标最多几个。 */
const STACKED_ICONS = 4;

/** 回复下面的来源：叠在一起的网站图标和总数，点开列出全部。没有来源时不显示。 */
export function BotSourceStack({ steps }: Pick<BotProcessProps, "steps">) {
	const sources = allBotSources(steps);
	if (sources.length === 0) return null;
	const sites = [
		...new Map(sources.map((source) => [sourceHost(source.url), source.url])).entries(),
	];
	return (
		<Disclosure
			label={
				<>
					<span className="flex shrink-0 -space-x-1.5">
						{sites.slice(0, STACKED_ICONS).map(([host, url]) => (
							<BotSourceIcon
								key={host}
								url={url}
								className="size-5 ring-2 ring-background"
							/>
						))}
					</span>
					<span className="truncate">{sources.length} 个来源</span>
				</>
			}
		>
			<BotSourceList sources={sources} className="mt-1 mb-1" />
		</Disclosure>
	);
}
