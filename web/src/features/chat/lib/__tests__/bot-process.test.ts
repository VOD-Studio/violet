import { expect, it } from "vitest";
import type { BotReply, BotToolCall } from "../../model/types";
import { botDoing, botSteps, hasBotFoot, summarizeBotSteps } from "../bot-process";

const reply = (tool_calls: BotToolCall[], more: Partial<BotReply> = {}): BotReply => ({
	status: "completed",
	revision: 1,
	updated_at: "2026-12-30T08:00:00Z",
	tool_calls,
	...more,
});
const look = (status: BotToolCall["status"], attachments: BotToolCall["attachments"]) => ({
	id: "look",
	name: "看附件",
	icon: "file",
	status,
	attachments,
});

it("看图和读文件各有说法，同一张看两次只算一张", () => {
	const photo = { message_id: "m1" };
	const file = { message_id: "m2", name: "路线.pdf", pages: 12 };
	const running = botSteps(reply([look("running", [file])], { status: "thinking" }), true);
	expect(botDoing(running, false)).toMatchObject({ label: "正在读", text: "路线.pdf，12 页" });
	const seeing = botSteps(reply([look("running", [photo])], { status: "thinking" }), true);
	expect(botDoing(seeing, false).label).toBe("正在看");

	const done = reply([look("completed", [photo]), look("completed", [photo, file])]);
	expect(summarizeBotSteps(botSteps(done, false), done)).toBe("看了 1 张图，读了 1 个文件");
});

it("到长度上限时即使没有过程也留着那一行", () => {
	expect(hasBotFoot(reply([]))).toBe(false);
	expect(hasBotFoot(reply([], { reason: "length" }))).toBe(true);
});
