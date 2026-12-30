import type { BotReply, BotSource, BotStepTask, BotToolCall } from "../model/types";

const BOT_REPLY_STATUSES = ["pending", "thinking", "streaming", "completed", "failed"];
const TOOL_CALL_STATUSES = ["running", "completed", "failed"];
const MAX_TOOL_CALLS = 40;
const MAX_SOURCES = 10;
const MAX_TASKS = 8;

function parseBotSources(value: unknown): BotSource[] {
	if (!Array.isArray(value)) return [];
	return value
		.filter(
			(item): item is BotSource =>
				typeof item?.title === "string" &&
				typeof item?.url === "string" &&
				/^https?:\/\//i.test(item.url),
		)
		.slice(0, MAX_SOURCES)
		.map(({ title, url }) => ({ title, url }));
}

function parseDuration(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function parseBotTasks(value: unknown): BotStepTask[] {
	if (!Array.isArray(value)) return [];
	return value
		.filter(
			(item): item is BotStepTask =>
				typeof item?.title === "string" && TOOL_CALL_STATUSES.includes(item?.status),
		)
		.slice(0, MAX_TASKS)
		.map(({ title, status, note, duration_ms }) => ({
			title,
			status,
			note: typeof note === "string" ? note : undefined,
			duration_ms: parseDuration(duration_ms),
		}));
}

function parseBotToolCalls(value: unknown): BotToolCall[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const calls: BotToolCall[] = [];
	for (const item of value) {
		if (calls.length >= MAX_TOOL_CALLS) break;
		if (!item || typeof item !== "object") continue;
		const call = item as Record<string, unknown>;
		if (typeof call.name !== "string" || call.name === "") continue;
		const status = call.status ?? "completed";
		if (typeof status !== "string" || !TOOL_CALL_STATUSES.includes(status)) continue;
		const parsed: BotToolCall = {
			name: call.name,
			status: status as BotToolCall["status"],
		};
		if (typeof call.id === "string" && call.id !== "") parsed.id = call.id;
		if (call.kind === "think") parsed.kind = "think";
		if (typeof call.icon === "string" && call.icon !== "") parsed.icon = call.icon;
		if (typeof call.detail === "string") parsed.detail = call.detail;
		if (typeof call.text === "string") parsed.text = call.text;
		const sources = parseBotSources(call.sources);
		if (sources.length > 0) parsed.sources = sources;
		const tasks = parseBotTasks(call.tasks);
		if (tasks.length > 0) parsed.tasks = tasks;
		if (typeof call.arguments === "string") parsed.arguments = call.arguments;
		if (typeof call.result === "string") parsed.result = call.result;
		if (typeof call.error === "string") parsed.error = call.error;
		const duration = parseDuration(call.duration_ms);
		if (duration !== undefined) parsed.duration_ms = duration;
		calls.push(parsed);
	}
	return calls.length > 0 ? calls : undefined;
}

/** 检查实时推送里的生成状态，格式不对时返回 undefined。 */
export function parseBotReply(value: unknown): BotReply | undefined {
	if (!value || typeof value !== "object") return undefined;
	const reply = value as Record<string, unknown>;
	if (
		typeof reply.status !== "string" ||
		!BOT_REPLY_STATUSES.includes(reply.status) ||
		typeof reply.revision !== "number" ||
		typeof reply.updated_at !== "string"
	)
		return undefined;
	const parsed: BotReply = {
		status: reply.status as BotReply["status"],
		revision: reply.revision,
		updated_at: reply.updated_at,
	};
	if (typeof reply.thinking === "string") parsed.thinking = reply.thinking;
	if (reply.thinking_default_expanded === true) parsed.thinking_default_expanded = true;
	const toolCalls = parseBotToolCalls(reply.tool_calls);
	if (toolCalls) parsed.tool_calls = toolCalls;
	return parsed;
}
