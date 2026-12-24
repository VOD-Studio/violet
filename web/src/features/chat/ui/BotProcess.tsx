import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { Check, ChevronRight, CircleAlert, Lightbulb, LoaderCircle, Search } from "lucide-react";
import { useId, useState } from "react";
import { type BotStep, sourceHost, summarizeBotSteps } from "../lib/bot-process";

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
	const Icon = step.kind === "think" ? Lightbulb : step.sources.length > 0 ? Search : Check;
	return <Icon {...iconProps(14)} aria-hidden />;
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
					<ul className="mt-1.5 flex flex-col rounded-lg bg-muted/60 p-1">
						{step.sources.map((source) => (
							<li key={source.url}>
								<a
									href={source.url}
									target="_blank"
									rel="noopener noreferrer"
									className="flex min-w-0 flex-col rounded-md px-2 py-1 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:flex-row sm:items-baseline sm:gap-3"
								>
									<span className="min-w-0 truncate sm:flex-1 text-foreground">
										{source.title || sourceHost(source.url)}
									</span>
									<span className="min-w-0 truncate text-xs sm:max-w-2/5 sm:shrink-0">
										{sourceHost(source.url)}
									</span>
								</a>
							</li>
						))}
					</ul>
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

/** 生成过程的数据。 */
export interface BotProcessProps {
	steps: BotStep[];
	/** 还在生成。 */
	live: boolean;
}

/** 回复之前想了什么、查了什么：平时一行，点开看全部。 */
export function BotProcess({ steps, live }: BotProcessProps) {
	const [open, setOpen] = useState(false);
	const panelID = useId();
	const summary = (
		<span className={cn("min-w-0 truncate", live && "chat-bot-working")}>
			{summarizeBotSteps(steps, live)}
		</span>
	);
	if (steps.length === 0) {
		return <p className="flex h-7 items-center text-[13px] text-muted-foreground">{summary}</p>;
	}
	return (
		<div className="w-full min-w-0 text-[13px] leading-5 text-muted-foreground">
			<button
				type="button"
				aria-expanded={open}
				aria-controls={panelID}
				onClick={() => setOpen(!open)}
				className="flex h-7 max-w-full items-center gap-1 rounded-md text-start transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
			>
				{summary}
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
				<div className="min-h-0 overflow-hidden">
					<ol className="pt-1.5 pb-2">
						{steps.map((step) => (
							<Step key={step.key} step={step} />
						))}
					</ol>
				</div>
			</div>
		</div>
	);
}
