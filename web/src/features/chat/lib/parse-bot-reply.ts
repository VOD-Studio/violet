import type {
	BotApproval,
	BotChoice,
	BotFileChange,
	BotPick,
	BotPicks,
	BotPlanItem,
	BotReply,
	BotReplyReason,
	BotSource,
	BotStepAttachment,
	BotStepTask,
	BotToolCall,
} from "../model/types";

const BOT_REPLY_STATUSES = ["pending", "thinking", "streaming", "completed", "failed"];
const TOOL_CALL_STATUSES = ["running", "completed", "failed"];
const REASONS: readonly unknown[] = ["model", "quota", "length", "approval", "timeout"];
const MAX_TOOL_CALLS = 40;
const MAX_SOURCES = 10;
const MAX_TASKS = 8;
const PICK_KINDS = ["place", "song", "video", "page", "thing"];

/** 列表里格式正确的对象，其余的丢掉。 */
function records(value: unknown): Record<string, unknown>[] {
	return Array.isArray(value)
		? value.filter((item) => item !== null && typeof item === "object")
		: [];
}

const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : undefined);
const count = (value: unknown) =>
	typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
const webAddress = (value: unknown) =>
	typeof value === "string" && /^https?:\/\//i.test(value) ? value : undefined;

function parsePlan(value: unknown): BotPlanItem[] {
	return records(value).flatMap(({ title, status }) =>
		typeof title === "string"
			? [
					{
						title,
						status: TOOL_CALL_STATUSES.includes(status as string)
							? (status as BotPlanItem["status"])
							: undefined,
					},
				]
			: [],
	);
}

function parseFiles(value: unknown): BotFileChange[] {
	return records(value).flatMap(({ path, added, removed, diff }) =>
		typeof path === "string"
			? [{ path, added: count(added), removed: count(removed), diff: text(diff) }]
			: [],
	);
}

function parseAttachments(value: unknown): BotStepAttachment[] {
	return records(value).flatMap(({ message_id, name, pages }) =>
		typeof message_id === "string"
			? [{ message_id, name: text(name), pages: count(pages) || undefined }]
			: [],
	);
}

function parseChoices(value: unknown): BotChoice[] {
	return records(value).flatMap(({ title, detail }) =>
		typeof title === "string" ? [{ title, detail: text(detail) }] : [],
	);
}

function parseApproval(value: unknown): BotApproval | undefined {
	const [item] = records([value]);
	const id = text(item?.id);
	const title = text(item?.title);
	const expires_at = text(item?.expires_at);
	if (!id || !title || !expires_at) return undefined;
	return {
		id,
		title,
		expires_at,
		detail: text(item.detail),
		command: text(item.command),
		user_id: text(item.user_id),
	};
}

const parseLabels = (value: unknown) =>
	Array.isArray(value) ? value.map((item) => text(item) ?? "") : undefined;

function parsePicks(value: unknown): BotPicks | undefined {
	const [picks] = records([value]);
	const items = records(picks?.items).flatMap((item): BotPick[] => {
		const title = text(item.title);
		if (!title) return [];
		return [
			{
				kind: PICK_KINDS.includes(item.kind as string)
					? (item.kind as BotPick["kind"])
					: "thing",
				title,
				note: text(item.note),
				reason: text(item.reason),
				url: webAddress(item.url),
				values: parseLabels(item.values),
			},
		];
	});
	return items.length > 0 ? { compare: parseLabels(picks.compare), items } : undefined;
}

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
		const plan = parsePlan(call.plan);
		if (plan.length > 0) parsed.plan = plan;
		if (typeof call.output === "string") parsed.output = call.output;
		if (count(call.omitted)) parsed.omitted = count(call.omitted);
		const files = parseFiles(call.files);
		if (files.length > 0) parsed.files = files;
		const attachments = parseAttachments(call.attachments);
		if (attachments.length > 0) parsed.attachments = attachments;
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
	parsed.model = text(reply.model);
	parsed.tokens = count(reply.tokens) || undefined;
	parsed.duration_ms = count(reply.duration_ms) || undefined;
	if (reply.stoppable === true) parsed.stoppable = true;
	if (reply.stopped_by_user === true) parsed.stopped_by_user = true;
	parsed.problem = text(reply.problem);
	if (REASONS.includes(reply.reason)) parsed.reason = reply.reason as BotReplyReason;
	parsed.resets_at = text(reply.resets_at);
	const choices = parseChoices(reply.choices);
	if (choices.length > 0) parsed.choices = choices;
	parsed.approval = parseApproval(reply.approval);
	parsed.picks = parsePicks(reply.picks);
	const toolCalls = parseBotToolCalls(reply.tool_calls);
	if (toolCalls) parsed.tool_calls = toolCalls;
	return parsed;
}
