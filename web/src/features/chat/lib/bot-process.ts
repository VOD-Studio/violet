import type {
	BotFileChange,
	BotPlanItem,
	BotReply,
	BotSource,
	BotStepAttachment,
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
	/** 看的图片和文件。 */
	attachments: BotStepAttachment[];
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
			attachments: [],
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
			...(failed ? { problem: call.error || (stopped ? "停下了" : undefined) } : {}),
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
			attachments: call.attachments ?? [],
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
function runningBotStep(steps: BotStep[]): BotStep | undefined {
	return steps.filter((step) => step.state === "running").at(-1);
}

/** 一步用什么图标。 */
export function botStepIcon(step: BotStep): string {
	return step.kind === "think" ? "think" : (step.icon ?? "");
}

/** 用了多少，例如「某模型，一共 1 分 20 秒，用了 1.8 万 token」；什么都没有时为空。 */
export function botUsage({ model, duration_ms, tokens }: BotReply): string {
	return [
		model,
		duration_ms && `一共 ${formatStepDuration(duration_ms)}`,
		tokens &&
			`用了 ${tokens < 10_000 ? tokens : `${Number((tokens / 10_000).toFixed(1))} 万`} token`,
	]
		.filter(Boolean)
		.join("，");
}

/** 水的几种动法：想、找、看、干活、写、等人点头。 */
export type BrookKind = "think" | "find" | "read" | "work" | "write" | "wait";

/** 步骤图标对应的说法和水的动法。 */
const DOING: Record<string, { label: string; kind: BrookKind }> = {
	search: { label: "正在找", kind: "find" },
	web: { label: "正在看", kind: "read" },
	read: { label: "正在看", kind: "read" },
	file: { label: "正在读", kind: "read" },
	memory: { label: "正在回忆", kind: "find" },
	chat: { label: "正在翻", kind: "find" },
	image: { label: "正在画", kind: "work" },
	run: { label: "正在运行", kind: "work" },
	edit: { label: "正在改", kind: "work" },
	plan: { label: "正在列计划", kind: "work" },
	agent: { label: "分头在做", kind: "find" },
};

/** 眼下在做的事。 */
export interface BotDoing {
	kind: BrookKind;
	label: string;
	/** 正在看的图片和文件。 */
	attachments: BotStepAttachment[];
	/** 做的对象：检索词、命令、正想到的那句、帮手的名字。 */
	text: string;
	/** 对象是命令，用等宽字。 */
	code: boolean;
}

/** 想到的最后一句，去掉 Markdown 标记。 */
function lastThought(text: string): string {
	const line = text.trimEnd().split("\n").at(-1) ?? "";
	return (
		line
			.replace(/^\s*(?:[#>*-]+|\d+\.)\s+/, "")
			.replace(/[*`]/g, "")
			.split(/(?<=[。！？!?])/)
			.at(-1)
			?.trim() ?? ""
	);
}

/** 这一步的对象写成一句。 */
function stepObject(step: BotStep): string {
	if (step.tasks.length > 0) {
		const running = step.tasks.filter(({ status }) => status === "running");
		return (running.length > 0 ? running : step.tasks).map(({ title }) => title).join("、");
	}
	if (step.plan.length > 0) {
		return (step.plan.find(({ status }) => status === "running") ?? step.plan[0]).title;
	}
	const names = step.attachments.flatMap(({ name, pages }) =>
		name ? [pages ? `${name}，${pages} 页` : name] : [],
	);
	return step.files.at(-1)?.path ?? (names.join("、") || step.detail || "");
}

/**
 * 眼下在做什么。
 *
 * @param writing - 正文已经开始写
 */
export function botDoing(steps: BotStep[], writing: boolean): BotDoing {
	const step = runningBotStep(steps);
	if (step?.kind === "tool") {
		const known = step.attachments.length
			? DOING[step.attachments.every(({ name }) => name) ? "file" : "read"]
			: Object.hasOwn(DOING, step.icon ?? "")
				? DOING[step.icon ?? ""]
				: undefined;
		return {
			kind: known?.kind ?? "find",
			label: known?.label ?? `正在${step.title}`,
			text: stepObject(step),
			code: step.output !== undefined,
			attachments: step.attachments,
		};
	}
	if (writing) return { kind: "write", label: "正在写", text: "", code: false, attachments: [] };
	return {
		kind: "think",
		label: "正在想",
		text: lastThought(step?.text ?? ""),
		code: false,
		attachments: [],
	};
}

/** 只想过时，想得比这久才留下一行，毫秒。 */
const LONG_THOUGHT_MS = 8000;

/** 做完以后的一行：看了几处、改了什么、用了多久；只想了一会儿的为空。 */
export function summarizeBotSteps(steps: BotStep[], reply: BotReply): string {
	if (steps.every((step) => step.kind === "think")) {
		const thought = steps.reduce((sum, step) => sum + step.ms, 0);
		const open = reply.thinking_default_expanded && steps.some((step) => step.text);
		if (!open && thought < LONG_THOUGHT_MS) return "";
		return thought < 1000 ? "想了一下" : `想了 ${formatStepDuration(thought)}`;
	}
	const parts: string[] = [];
	const found = allBotSources(steps).length;
	const changed = new Set(steps.flatMap((step) => step.files.map(({ path }) => path))).size;
	const runs = steps.filter((step) => step.output).length;
	const seen = new Map(
		steps.flatMap((step) =>
			step.attachments.map(
				(item) => [`${item.message_id} ${item.name ?? ""}`, item] as const,
			),
		),
	);
	const documents = [...seen.values()].filter(({ name }) => name).length;
	if (found > 0) parts.push(`看了 ${found} 处`);
	if (seen.size > documents) parts.push(`看了 ${seen.size - documents} 张图`);
	if (documents > 0) parts.push(`读了 ${documents} 个文件`);
	if (changed > 0) parts.push(`改了 ${changed} 个文件`);
	else if (runs > 0) parts.push(`运行了 ${runs} 次`);
	if (parts.length === 0) {
		const only = steps.find((step) => step.kind === "tool");
		parts.push(only?.title ?? "", ...(only?.problem ? [only.problem] : []));
	}
	if (reply.duration_ms) parts.push(`用了 ${formatStepDuration(reply.duration_ms)}`);
	return parts.join("，");
}

/** 气泡下面有没有那一行：还在做、没做完，或者做完后有值得一提的过程。 */
export function hasBotFoot(reply: BotReply | undefined): reply is BotReply {
	if (!reply) return false;
	if (reply.status !== "completed" || reply.reason === "length") return true;
	const steps = botSteps(reply, false);
	return steps.length > 0 && summarizeBotSteps(steps, reply) !== "";
}
