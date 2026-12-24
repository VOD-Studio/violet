import type { BotReply, BotSource } from "../model/types";

/** 生成过程里的一步，用于展示。 */
export interface BotStep {
	key: string;
	kind: "think" | "tool";
	title: string;
	/** 图标的名称，不认识的按普通工具显示。 */
	icon?: string;
	/** 检索词、网址等使用的对象。 */
	detail?: string;
	text?: string;
	state: "running" | "done" | "failed";
	/** 没有成功的原因。 */
	problem?: string;
	sources: BotSource[];
	ms: number;
	/** 早先回复留下的调用参数与返回内容原文。 */
	raw: { label: string; value: string }[];
}

export function isBotReplyActive(reply: BotReply | undefined): boolean {
	return (
		reply?.status === "pending" || reply?.status === "thinking" || reply?.status === "streaming"
	);
}

/**
 * 整理出按先后排列的步骤。
 *
 * @param live - 是否还在生成；结束后仍标着进行中的步骤算作停下。
 */
export function botSteps(reply: BotReply | undefined, live: boolean): BotStep[] {
	const steps: BotStep[] = [];
	if (reply?.thinking) {
		steps.push({
			key: "thinking",
			kind: "think",
			title: "思考",
			text: reply.thinking,
			state: "done",
			sources: [],
			ms: 0,
			raw: [],
		});
	}
	for (const [index, call] of (reply?.tool_calls ?? []).entries()) {
		const stopped = call.status === "running" && !live;
		const failed = stopped || call.status === "failed";
		steps.push({
			key: call.id ?? `${call.name}-${index}`,
			kind: call.kind === "think" ? "think" : "tool",
			title: call.name,
			icon: call.icon,
			detail: call.detail,
			text: call.text,
			state: failed ? "failed" : call.status === "running" ? "running" : "done",
			...(failed ? { problem: call.error || (stopped ? "停下了" : "没有成功") } : {}),
			sources: call.sources ?? [],
			ms: call.duration_ms ?? 0,
			raw: [
				{ label: "参数", value: call.arguments ?? "" },
				{ label: "结果", value: call.result ?? "" },
			].filter((item) => item.value !== ""),
		});
	}
	return steps;
}

/** 发言前自己核对的一步，只在过程里列出，不写进小结。 */
function isSelfCheck(step: BotStep): boolean {
	return step.icon === "check";
}

/** 网址的主机名，去掉 www。 */
export function sourceHost(url: string): string {
	try {
		return new URL(url).host.replace(/^www\./, "");
	} catch {
		return "";
	}
}

export function formatStepDuration(ms: number): string {
	return ms < 60_000
		? `${Math.max(1, Math.round(ms / 1000))} 秒`
		: `${Math.round(ms / 60_000)} 分钟`;
}

/** 全部来源，每个网址一条。 */
export function allBotSources(steps: BotStep[]): BotSource[] {
	return [
		...new Map(
			steps.flatMap((step) => step.sources.map((source) => [source.url, source] as const)),
		).values(),
	];
}

/** 收起时用谁的图标：正在做的那一步，结束后是最能代表这次回复的一步。 */
export function leadingBotStep(steps: BotStep[], live: boolean): BotStep | undefined {
	const now = live ? steps.filter((step) => step.state === "running").at(-1) : undefined;
	const tools = steps.filter((step) => step.kind === "tool" && !isSelfCheck(step));
	return now ?? tools.find((step) => step.sources.length > 0) ?? tools[0] ?? steps[0];
}

/** 收起时的一行字：进行中写正在做的事，结束后写做过什么。 */
export function summarizeBotSteps(steps: BotStep[], live: boolean): string {
	const now = live ? steps.filter((step) => step.state === "running").at(-1) : undefined;
	if (now) {
		return now.kind === "think" ? "正在想" : [now.title, now.detail].filter(Boolean).join("：");
	}
	if (steps.length === 0) return live ? "正在想" : "";
	const thought = steps.reduce((sum, step) => sum + (step.kind === "think" ? step.ms : 0), 0);
	const found = allBotSources(steps).length;
	const used = [
		...new Set(
			steps
				.filter(
					(step) =>
						step.kind === "tool" && step.sources.length === 0 && !isSelfCheck(step),
				)
				.map((step) => step.title),
		),
	];
	const parts: string[] = [];
	if (thought >= 1000) parts.push(`想了 ${formatStepDuration(thought)}`);
	if (found > 0) parts.push(`看了 ${found} 个来源`);
	if (used.length > 0) {
		parts.push(
			used.length > 2
				? `${used.slice(0, 2).join("、")}等 ${used.length} 项`
				: used.join("、"),
		);
	}
	return parts.join(" · ") || "想了一下";
}
