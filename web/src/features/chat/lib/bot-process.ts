import type {
	BotFileChange,
	BotPlanItem,
	BotReply,
	BotSource,
	BotStepTask,
	ChatMessage,
} from "../model/types";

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
	/** 分给几个帮手同时去做的事。 */
	tasks: BotStepTask[];
	plan: BotPlanItem[];
	/** 命令输出的末尾，不是运行命令时省略。 */
	output?: string[];
	/** 输出前面省略的行数。 */
	omitted: number;
	files: BotFileChange[];
	ms: number;
	/** 早先回复留下的调用参数与返回内容原文。 */
	raw: { label: string; value: string }[];
}

export function isBotReplyActive(reply: BotReply | undefined): boolean {
	return (
		reply?.status === "pending" || reply?.status === "thinking" || reply?.status === "streaming"
	);
}

/** 把接着想的并进上一步：中间只用了不展示的工具时，会连着送来好几段。 */
function joinThought(last: BotStep, next: BotStep) {
	last.text = [last.text, next.text].filter(Boolean).join("\n\n") || undefined;
	last.ms += next.ms;
	last.state = next.state;
	last.problem = next.problem;
}

/**
 * 整理出按先后排列的步骤，连续的思考合成一步。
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
			tasks: [],
			plan: [],
			omitted: 0,
			files: [],
			ms: 0,
			raw: [],
		});
	}
	for (const [index, call] of (reply?.tool_calls ?? []).entries()) {
		// 早先的回复里有发言前自己核对的一步，读者不需要看
		if (call.icon === "check") continue;
		const stopped = call.status === "running" && !live;
		const failed = stopped || call.status === "failed";
		const step: BotStep = {
			key: call.id ?? `${call.name}-${index}`,
			kind: call.kind === "think" ? "think" : "tool",
			title: call.name,
			icon: call.icon,
			detail: call.detail,
			text: call.text,
			state: failed ? "failed" : call.status === "running" ? "running" : "done",
			...(failed ? { problem: call.error || (stopped ? "停下了" : "没有成功") } : {}),
			sources: call.sources ?? [],
			tasks: (call.tasks ?? []).map((task) =>
				task.status === "running" && !live ? { ...task, status: "failed" } : task,
			),
			plan: call.plan ?? [],
			output:
				call.output === undefined && call.icon !== "run"
					? undefined
					: (call.output?.replace(/\n+$/, "").split("\n") ?? []),
			omitted: call.omitted ?? 0,
			files: call.files ?? [],
			ms: call.duration_ms ?? 0,
			raw: [
				{ label: "参数", value: call.arguments ?? "" },
				{ label: "结果", value: call.result ?? "" },
			].filter((item) => item.value !== ""),
		};
		const last = steps.at(-1);
		if (step.kind === "think" && last?.kind === "think") joinThought(last, step);
		else steps.push(step);
	}
	return steps;
}

/**
 * 判断一条消息是不是只想过、什么也没说的回复。它决定不开口，或只发了表情和图片，这些另有消息，不值得单独占一条。
 */
export function isSilentBotReply(message: Pick<ChatMessage, "content" | "bot_reply">): boolean {
	return (
		message.bot_reply?.status === "completed" &&
		!message.content &&
		botSteps(message.bot_reply, false).every((step) => step.kind === "think")
	);
}

/** 网址的主机名，去掉 www。 */
export function sourceHost(url: string): string {
	try {
		return new URL(url).host.replace(/^www\./, "");
	} catch {
		return "";
	}
}

/** 用时，例如「8 秒」「9 分 46 秒」。 */
export function formatStepDuration(ms: number): string {
	const seconds = Math.max(1, Math.round(ms / 1000));
	const rest = seconds % 60;
	if (seconds < 60) return `${seconds} 秒`;
	return `${Math.floor(seconds / 60)} 分${rest ? ` ${rest} 秒` : "钟"}`;
}

/** 全部来源，每个网址一条。 */
export function allBotSources(steps: BotStep[]): BotSource[] {
	return [
		...new Map(
			steps.flatMap((step) => step.sources.map((source) => [source.url, source] as const)),
		).values(),
	];
}

/** 正在做的一步，没有时为 undefined。 */
export function runningBotStep(steps: BotStep[]): BotStep | undefined {
	return steps.filter((step) => step.state === "running").at(-1);
}

/** 一步用什么图标。 */
export function botStepIcon(step: BotStep): string {
	return step.kind === "think" ? "think" : (step.icon ?? "");
}

/** 小结前面的图标：做过哪几类事，每类一个，最多四个。 */
export function botStepIcons(steps: BotStep[]): string[] {
	return [...new Set(steps.map(botStepIcon))].slice(0, 4);
}

/** 进行中那一格显示哪一步：正在做的，没有内容可看时留着上一步的。 */
export function focusedBotStep(steps: BotStep[]): BotStep | undefined {
	return steps
		.filter(
			(step) =>
				step.text ||
				step.detail ||
				step.sources.length ||
				step.tasks.length ||
				step.plan.length ||
				step.files.length,
		)
		.at(-1);
}

/** 改过的全部文件，同一个文件改了几次只算一个，行数相加。 */
export function changedFiles(steps: BotStep[]): BotFileChange[] {
	const files = new Map<string, BotFileChange>();
	for (const { path, added, removed } of steps.flatMap((step) => step.files)) {
		const last = files.get(path);
		files.set(path, {
			path,
			added: added + (last?.added ?? 0),
			removed: removed + (last?.removed ?? 0),
		});
	}
	return [...files.values()];
}

/** 用了多少，例如「某模型，1 分 20 秒，用了 1.8 万 token」；什么都没有时为空。 */
export function botUsage({ model, duration_ms, tokens }: BotReply): string {
	return [
		model,
		duration_ms && formatStepDuration(duration_ms),
		tokens &&
			`用了 ${tokens < 10_000 ? tokens : `${Number((tokens / 10_000).toFixed(1))} 万`} token`,
	]
		.filter(Boolean)
		.join("，");
}

/** 做完以后的一行小结：想了多久、看了几处、跑了什么、改了什么，最多说三项。 */
export function summarizeBotSteps(steps: BotStep[]): string {
	const thought = steps.reduce((sum, step) => sum + (step.kind === "think" ? step.ms : 0), 0);
	const found = allBotSources(steps).length;
	const helpers = steps.find((step) => step.tasks.length > 0)?.tasks.length ?? 0;
	const runs = steps.filter((step) => step.output).length;
	const changed = changedFiles(steps).length;
	const used = [
		...new Set(
			steps
				.filter(
					(step) =>
						step.kind === "tool" &&
						!step.output &&
						step.sources.length + step.tasks.length + step.files.length === 0,
				)
				.map((step) => step.title),
		),
	];
	const parts: string[] = [];
	if (thought >= 1000) parts.push(`想了 ${formatStepDuration(thought)}`);
	else if (steps.some((step) => step.kind === "think")) parts.push("想了一下");
	if (found > 0) parts.push(`看了 ${found} 处`);
	if (helpers > 0) parts.push(`${helpers} 个帮手分头做`);
	if (runs > 0) parts.push(`运行 ${runs} 次`);
	if (changed > 0) parts.push(`改了 ${changed} 个文件`);
	if (used.length > 0) {
		parts.push(
			used.length > 2
				? `${used.slice(0, 2).join("、")}等 ${used.length} 项`
				: used.join("、"),
		);
	}
	if (parts.length > 3 && helpers > 0) parts.splice(parts.indexOf(`${helpers} 个帮手分头做`), 1);
	return parts.slice(0, 3).join("，") || "想了一下";
}
