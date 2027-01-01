import { expect, it } from "vitest";
import type { BotReply } from "../../model/types";
import { parseBotReply } from "../parse-bot-reply";

const full: BotReply = {
	status: "thinking",
	revision: 3,
	updated_at: "2026-12-24T00:00:00Z",
	model: "某模型",
	tokens: 1200,
	duration_ms: 3000,
	stoppable: true,
	stopped_by_user: true,
	problem: "没连上",
	choices: [{ title: "周六", detail: "人少" }],
	approval: { id: "a", title: "推送", command: "git push", expires_at: "2026-12-24T00:01:00Z" },
	picks: {
		compare: ["人均"],
		items: [{ kind: "place", title: "小食堂", url: "https://a.example", values: ["22"] }],
	},
	tool_calls: [
		{
			id: "r",
			name: "跑测试",
			icon: "run",
			status: "completed",
			output: "ok",
			omitted: 4,
			files: [{ path: "a.go", added: 1, removed: 0, diff: "+x" }],
			plan: [{ title: "先看" }, { title: "再改", status: "running" }],
		},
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
	const odd = parseBotReply({
		...full,
		tokens: "多",
		choices: "周六",
		approval: { id: "a" },
		picks: { items: [{ kind: "gadget", title: "灯", url: "javascript:alert(1)" }, null] },
	});
	expect(odd).toMatchObject({ picks: { items: [{ kind: "thing", title: "灯" }] } });
	expect(odd?.picks?.items[0].url).toBeUndefined();
	expect([odd?.tokens, odd?.choices, odd?.approval]).toEqual([undefined, undefined, undefined]);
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

it("读出没写完的原因、由谁点头和看的附件，不认识的原因不留", () => {
	const reply = parseBotReply({
		status: "failed",
		revision: 1,
		updated_at: "2026-12-30T08:00:00Z",
		reason: "quota",
		resets_at: "2026-12-31T00:00:00Z",
		approval: { id: "p", title: "推上去", expires_at: "2026-12-30T08:10:00Z", user_id: "u" },
		tool_calls: [
			{
				name: "读文件",
				status: "completed",
				attachments: [
					{ message_id: "m1" },
					{ message_id: "m2", name: "路线.pdf", pages: 12 },
					{ name: "没有出处" },
				],
			},
		],
	});
	expect(reply).toMatchObject({
		reason: "quota",
		resets_at: "2026-12-31T00:00:00Z",
		approval: { user_id: "u" },
	});
	expect(reply?.tool_calls?.[0].attachments).toEqual([
		{ message_id: "m1" },
		{ message_id: "m2", name: "路线.pdf", pages: 12 },
	]);
	expect(
		parseBotReply({
			status: "failed",
			revision: 1,
			updated_at: "2026-12-30T08:00:00Z",
			reason: "别的",
		})?.reason,
	).toBeUndefined();
});
