import { type MofuBotEmbed, mofuBotEmbedQuery } from "@entities/mofubot/api/queries";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render as renderBare, screen, within } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, expect, it } from "vitest";
import type { BotReply, BotToolCall, ChatMessage } from "../../model/types";
import { BotReplyMessage } from "../BotReplyMessage";

afterEach(cleanup);

function botMessage(reply?: Partial<BotReply>, content = "最终答案"): ChatMessage {
	const now = new Date().toISOString();
	return {
		id: "reply-1",
		conversation_id: "conversation-1",
		sender: {
			id: "bot-1",
			username: "mofu",
			display_name: "Mofu",
			avatar_url: "",
			is_bot: true,
		},
		type: "text",
		content,
		...(reply
			? { bot_reply: { status: "completed", revision: 1, updated_at: now, ...reply } }
			: {}),
		reactions: [],
		is_deleted: false,
		created_at: now,
	};
}

/** 带有 MofuBot 图标地址的渲染环境。 */
function render(ui: ReactElement) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	client.setQueryData<MofuBotEmbed>([...mofuBotEmbedQuery.queryKey], {
		site_id: "s",
		script_url: "/mofubot/widget.js",
		icon_url: "/mofubot/v1/icons/",
	});
	return renderBare(ui, {
		wrapper: ({ children }: { children: ReactNode }) => (
			<QueryClientProvider client={client}>{children}</QueryClientProvider>
		),
	});
}

const view = (message: ChatMessage) => <BotReplyMessage message={message} viewerID="viewer-1" />;
const thought: BotToolCall = {
	id: "t",
	kind: "think",
	name: "思考",
	text: "先查一下",
	status: "completed",
	duration_ms: 8200,
};
const search: BotToolCall = {
	id: "s",
	name: "联网检索",
	detail: "虎尾兰 养护",
	status: "completed",
	sources: [{ title: "虎尾兰怎么养", url: "https://www.a.example/care" }],
};

it("没有过程时只有正文", () => {
	render(view(botMessage()));
	expect(screen.getByText("最终答案")).toBeTruthy();
	expect(screen.queryByRole("button")).toBeNull();
	expect(screen.getByRole("status").textContent).toBe("");
});

it("过程先写正在做的事，写完换成一行小结，点开才看得到全部", () => {
	const { rerender } = render(view(botMessage({ status: "pending" }, "")));
	expect(screen.getByText("正在想")).toBeTruthy();
	expect(screen.queryByRole("button")).toBeNull();

	rerender(
		view(
			botMessage(
				{
					status: "thinking",
					tool_calls: [thought, { ...search, status: "running", sources: undefined }],
				},
				"",
			),
		),
	);
	const working = screen.getByRole("button", { name: "正在回复" });
	expect(working.getAttribute("aria-expanded"), "进行中逐步列出").toBe("true");
	expect(screen.getByText("8 秒")).toBeTruthy();
	expect(screen.getByText("联网检索").className).toContain("chat-bot-working");
	expect(screen.getByRole("status").textContent).toBe("正在回复");

	rerender(view(botMessage({ tool_calls: [thought, search] })));
	const button = screen.getByRole("button", { name: "想了 8 秒 · 看了 1 个来源" });
	const panel = document.getElementById(button.getAttribute("aria-controls") ?? "");
	expect(button.getAttribute("aria-expanded")).toBe("false");
	expect(panel?.hasAttribute("inert")).toBe(true);
	fireEvent.click(button);
	expect(button.getAttribute("aria-expanded")).toBe("true");
	expect(panel?.hasAttribute("inert")).toBe(false);
	expect(screen.getByText("先查一下")).toBeTruthy();
	const link = within(panel as HTMLElement).getByRole("link", { name: /虎尾兰怎么养/ });
	expect(link.getAttribute("href")).toBe("https://www.a.example/care");
	expect(link.getAttribute("rel")).toBe("noopener noreferrer");
	expect(link.textContent).toContain("a.example");
	expect(screen.getByRole("status").textContent).toBe("");
});

it("展开后收到新内容不会自己收起", () => {
	const { rerender } = render(
		view(botMessage({ status: "streaming", tool_calls: [thought] }, "第一段")),
	);
	fireEvent.click(screen.getByRole("button"));
	rerender(
		view(
			botMessage(
				{ status: "streaming", revision: 2, tool_calls: [thought, search] },
				"第一段，第二段",
			),
		),
	);
	expect(screen.getByRole("button").getAttribute("aria-expanded")).toBe("true");
	expect(screen.queryByText("1 个来源")).toBeNull();
});

it("进行中被读者收起后不再自己展开，核对的一步不写进小结", () => {
	const check: BotToolCall = {
		id: "c",
		name: "核对有没有办到",
		icon: "check",
		status: "completed",
	};
	const { rerender } = render(
		view(
			botMessage({ status: "thinking", tool_calls: [{ ...thought, status: "running" }] }, ""),
		),
	);
	fireEvent.click(screen.getByRole("button", { name: "正在回复" }));
	expect(screen.getByRole("button", { name: "正在想" })).toBeTruthy();
	rerender(
		view(
			botMessage(
				{ status: "thinking", tool_calls: [thought, { ...check, status: "running" }] },
				"",
			),
		),
	);
	const button = screen.getByRole("button", { name: "核对有没有办到" });
	expect(button.getAttribute("aria-expanded")).toBe("false");
	rerender(view(botMessage({ tool_calls: [thought, check] })));
	expect(screen.getByRole("button", { name: "想了 8 秒" })).toBeTruthy();
});

it("还在写时不为网址取预览", () => {
	const draft = "看这篇 https://b.example/wat";
	const { container, rerender } = render(view(botMessage({ status: "streaming" }, draft)));
	expect(container.querySelector("[data-chat-link-cards]")).toBeNull();
	rerender(view(botMessage({ status: "completed" }, `${draft}er`)));
	expect(container.querySelector("[data-chat-link-cards]")).toBeTruthy();
});

it("写完后列出来源，图标取不到时显示域名首字", () => {
	const again = { title: "再看一次", url: "https://www.a.example/care" };
	const other = { title: "浇水", url: "https://b.example/water" };
	render(
		view(botMessage({ tool_calls: [search, { ...search, id: "r", sources: [again, other] }] })),
	);
	const button = screen.getByRole("button", { name: "2 个来源" });
	const icons = button.querySelectorAll("img");
	expect([...icons].map((icon) => icon.getAttribute("src"))).toEqual([
		"/mofubot/v1/icons/www.a.example",
		"/mofubot/v1/icons/b.example",
	]);
	fireEvent.load(icons[0]);
	fireEvent.error(icons[1]);
	expect(button.querySelectorAll("img")).toHaveLength(1);
	expect(button.textContent).toBe("B2 个来源");
});

it("失败时说明没有写完，进行中的步骤算停下", () => {
	render(
		view(
			botMessage(
				{
					status: "failed",
					tool_calls: [
						{ name: "画图", status: "running" },
						{ name: "发布推文", status: "failed", error: "已取消" },
					],
				},
				"写到一半",
			),
		),
	);
	expect(screen.getByRole("status").textContent).toBe("没有写完");
	expect(screen.getByRole("button", { name: "画图、发布推文" })).toBeTruthy();
	expect(screen.getByText("（停下了）")).toBeTruthy();
	expect(screen.getByText("（已取消）")).toBeTruthy();
});

it("很久没有更新时不再显示正在回复", () => {
	render(
		view(
			botMessage(
				{ status: "streaming", updated_at: new Date(Date.now() - 180_000).toISOString() },
				"写到一半",
			),
		),
	);
	expect(screen.getByRole("status").textContent).toBe("没有写完");
});

it("早先回复的思考、参数和结果照样能看", () => {
	render(
		view(
			botMessage({
				thinking: "分析问题",
				tool_calls: [
					{
						name: "web_search",
						status: "completed",
						arguments: '{"q":"violet"}',
						result: "三条结果",
					},
					{ name: "web_fetch", status: "failed", error: "连接超时" },
				],
			}),
		),
	);
	expect(screen.getByRole("button", { name: "web_search、web_fetch" })).toBeTruthy();
	for (const text of ["分析问题", '{"q":"violet"}', "三条结果", "（连接超时）"]) {
		expect(screen.getByText(text)).toBeTruthy();
	}
});
