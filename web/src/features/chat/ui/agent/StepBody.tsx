import type { BotStep } from "../../lib/bot-process";
import { BotSourceList } from "../BotSources";
import { AgentCrew } from "./AgentCrew";
import { AgentDiff } from "./AgentDiff";
import { AgentPlan } from "./AgentPlan";
import { AgentTerminal } from "./AgentTerminal";
import { Thought } from "./Thought";

/** 这一步有没有可以展开看的内容。 */
export function hasStepBody(step: BotStep): boolean {
	return (
		(step.kind === "think" && Boolean(step.text)) ||
		step.output !== undefined ||
		step.sources.length +
			step.tasks.length +
			step.plan.length +
			step.files.length +
			step.raw.length >
			0
	);
}

export interface StepBodyProps {
	step: BotStep;
	/** 给出时长的内容只看一部分，点按钮看全部。 */
	onMore?: () => void;
}

/** 一步里面的内容，每种东西一种样子。 */
export function StepBody({ step, onMore }: StepBodyProps) {
	return (
		<>
			{step.kind === "think" && step.text && (
				<Thought text={step.text} className="text-sm text-muted-foreground" />
			)}
			{step.tasks.length > 0 && <AgentCrew tasks={step.tasks} />}
			{step.sources.length > 0 && <BotSourceList sources={step.sources} />}
			{step.output && (
				<AgentTerminal
					command={step.detail}
					lines={step.output}
					omitted={step.omitted}
					onMore={onMore}
				/>
			)}
			{step.files.length > 0 && <AgentDiff files={step.files} onMore={onMore} />}
			{step.plan.length > 0 && <AgentPlan plan={step.plan} />}
			{step.raw.map((item) => (
				<div key={item.label}>
					<span className="text-xs">{item.label}</span>
					<pre className="mt-0.5 rounded-[13px] bg-(--chat-quote,var(--secondary)) px-3 py-2 font-mono text-xs whitespace-pre-wrap">
						{item.value}
					</pre>
				</div>
			))}
		</>
	);
}
