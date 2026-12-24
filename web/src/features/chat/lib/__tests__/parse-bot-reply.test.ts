import { expect, it } from "vitest";
import type { BotReply } from "../../model/types";
import { parseBotReply } from "../parse-bot-reply";

const full: BotReply = {
	status: "thinking",
	revision: 3,
	updated_at: "2026-12-24T00:00:00Z",
	tool_calls: [
		{
			id: "t",
			kind: "think",
			name: "思考",
			text: "先查一下",
			status: "completed",
			duration_ms: 8,
		},
		{
			id: "a",
			name: "分头查资料",
			icon: "agent",
			detail: "虎尾兰",
			status: "running",
			sources: [{ title: "养护", url: "https://a.example/care" }],
			tasks: [
				{ title: "查光照", status: "running", note: "联网检索" },
				{ title: "查浇水", status: "completed", duration_ms: 900 },
			],
		},
		{ name: "web_search", status: "failed", arguments: "{}", result: "", error: "超时" },
	],
};

it("推送里的每一项都留下来", () => {
	expect(parseBotReply(JSON.parse(JSON.stringify(full)))).toEqual(full);
});

it("丢掉格式不对的内容", () => {
	expect(parseBotReply({ ...full, status: "unknown" })).toBeUndefined();
	const [call] =
		parseBotReply({
			...full,
			tool_calls: [
				{
					name: "联网检索",
					status: "completed",
					icon: 1,
					duration_ms: -1,
					sources: [{ title: "坏的", url: "javascript:alert(1)" }],
					tasks: [null, { title: "查光照", status: "" }],
				},
				{ name: "", status: "completed" },
			],
		})?.tool_calls ?? [];
	expect(call).toEqual({ name: "联网检索", status: "completed" });
});
