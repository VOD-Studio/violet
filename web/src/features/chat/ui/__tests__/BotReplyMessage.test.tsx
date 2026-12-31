import { type MofuBotEmbed, mofuBotEmbedQuery } from "@entities/mofubot/api/queries";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	act,
	cleanup,
	fireEvent,
	render as renderBare,
	screen,
	within,
} from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
	type MessageActions,
	MessageActionsProvider,
	MessageAnswersProvider,
} from "../../hooks/use-message-actions";
import { isSilentBotReply } from "../../lib/bot-process";
import { markMessageArrived } from "../../model/chat-live-replies";
import type { BotReply, BotToolCall, ChatMessage } from "../../model/types";
import { BotReplyMessage } from "../BotReplyMessage";

const api = vi.hoisted(() => ({ apiPost: vi.fn().mockResolvedValue(null) }));
vi.mock("@shared/api/request", async (load) => ({ ...(await load<object>()), ...api }));

afterEach(() => {
	cleanup();
	api.apiPost.mockClear();
});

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

it("写正文前只有一格眼下：先写正在做的事，写完换成小结，点开才看得到全部", () => {
	// 刚开始时后端省略正文
	const blank = { ...botMessage({ status: "thinking" }), content: undefined };
	const { container, rerender } = render(view(blank));
	expect(screen.getByText("正在想")).toBeTruthy();
	expect(screen.queryByText("想了一下")).toBeNull();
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
	expect(screen.getByText("正在联网检索")).toBeTruthy();
	expect(screen.getByText("虎尾兰 养护")).toBeTruthy();
	expect(screen.queryByRole("button")).toBeNull();
	expect(screen.queryByText("正在想")).toBeNull();
	expect(screen.getByRole("status").textContent).toBe("正在回复");

	rerender(view(botMessage({ tool_calls: [thought, search] })));
	const button = screen.getByRole("button", { name: "想了 8 秒，看了 1 处" });
	const panel = document.getElementById(button.getAttribute("aria-controls") ?? "");
	expect(button.getAttribute("aria-expanded")).toBe("false");
	expect(panel?.hasAttribute("inert")).toBe(true);
	expect(container.querySelector("[data-running]"), "写完后图标不再动").toBeNull();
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

it("换一件事做时只写新的那件，不留下上一件", () => {
	const doing = (id: string, name: string) =>
		view(
			botMessage(
				{ status: "thinking", tool_calls: [{ ...search, id, name, status: "running" }] },
				"",
			),
		);
	const { rerender } = render(doing("s", "联网检索"));
	expect(screen.getByText("正在联网检索")).toBeTruthy();
	rerender(doing("r", "阅读内容"));
	expect(screen.getByText("正在阅读内容")).toBeTruthy();
	expect(screen.queryByText("正在联网检索")).toBeNull();
	rerender(
		view(botMessage({ status: "thinking", tool_calls: [{ ...search, sources: [] }] }, "")),
	);
	expect(screen.getByText("正在想")).toBeTruthy();
	expect(screen.queryByText("正在阅读内容")).toBeNull();
});

it("展开后收到新内容不会自己收起", () => {
	const { rerender } = render(view(botMessage({ tool_calls: [thought] }, "第一段")));
	fireEvent.click(screen.getByRole("button", { name: "想了 8 秒" }));
	rerender(view(botMessage({ revision: 2, tool_calls: [thought, search] }, "第一段，第二段")));
	const button = screen.getByRole("button", { name: "想了 8 秒，看了 1 处" });
	expect(button.getAttribute("aria-expanded")).toBe("true");
});

it("想的内容直接看得到，想得久了换说法并写出用时", () => {
	vi.useFakeTimers();
	const pondering = (text: string) =>
		view(
			botMessage(
				{ status: "thinking", tool_calls: [{ ...thought, text, status: "running" }] },
				"",
			),
		);
	const { rerender } = render(pondering("先"));
	expect(screen.getByText("正在想")).toBeTruthy();
	rerender(pondering("先查一下"));
	expect(screen.getByText("先查一下")).toBeTruthy();
	act(() => vi.advanceTimersByTime(74_000));
	expect(screen.getByText("1 分 14 秒")).toBeTruthy();
	expect(screen.queryByText("正在想")).toBeNull();
	vi.useRealTimers();
});

it("查完一步再想的时候，那一格还留着找到的网站", () => {
	const view2 = (calls: BotToolCall[]) =>
		view(botMessage({ status: "thinking", tool_calls: calls }, ""));
	const { rerender } = render(view2([{ ...search, status: "running", sources: undefined }]));
	expect(screen.queryByText("a.example")).toBeNull();
	rerender(view2([search]));
	expect(screen.getByText("a.example")).toBeTruthy();
	expect(screen.getByText("正在想")).toBeTruthy();
});

it("写正文时上面一行说正在写，又去查东西就换成那件事", () => {
	const again: BotToolCall = { ...search, id: "s2", status: "running", sources: undefined };
	const { rerender } = render(
		view(botMessage({ status: "streaming", tool_calls: [thought] }, "第一段")),
	);
	expect(screen.getByText("正在写")).toBeTruthy();
	rerender(view(botMessage({ status: "streaming", tool_calls: [thought, again] }, "第一段")));
	expect(screen.getByText("正在联网检索")).toBeTruthy();
	expect(screen.getByText("第一段")).toBeTruthy();
});

it("名字、引用、过程和正文在同一个气泡里", () => {
	const { container } = render(
		<BotReplyMessage
			message={botMessage({ tool_calls: [thought] })}
			viewerID="viewer-1"
			sender={<span>Mofu</span>}
			replyPreview={<span>引用的话</span>}
		/>,
	);
	const bubbles = container.querySelectorAll("[data-chat-bubble]");
	expect(bubbles).toHaveLength(1);
	expect(bubbles[0].textContent).toMatch(/^Mofu引用的话想了 8 秒.*最终答案$/);
});

it("连着想的合成一步，内容按 Markdown 显示，链接不另出卡片", () => {
	const url = "https://www.bilibili.com/video/BV1xx411c7mD";
	const { container } = render(
		view(
			botMessage({
				tool_calls: [
					{ ...thought, id: "t1", text: "**先看权限**", duration_ms: 2000 },
					{ ...thought, id: "t2", text: undefined, duration_ms: 1000 },
					{ ...thought, id: "t3", text: `参考 ${url}`, duration_ms: 3000 },
				],
			}),
		),
	);
	fireEvent.click(screen.getByRole("button", { name: "想了 6 秒" }));
	expect(screen.getByText("先看权限").tagName).toBe("STRONG");
	expect(screen.getByRole("link", { name: url })).toBeTruthy();
	expect(container.textContent).not.toContain("**");
	expect(container.querySelectorAll(`a[href*="BV1xx411c7mD"]`)).toHaveLength(1);
	expect(screen.queryByText("想了想")).toBeNull();
});

it("只想过、什么也没说的回复不单独占一条", () => {
	const ponder = { ...thought, text: undefined };
	expect(isSilentBotReply(botMessage({ tool_calls: [ponder] }, ""))).toBe(true);
	expect(isSilentBotReply({ ...botMessage({}), content: undefined })).toBe(true);
	expect(isSilentBotReply(botMessage({ tool_calls: [ponder, search] }, "")), "办过事的留下").toBe(
		false,
	);
	expect(isSilentBotReply(botMessage({ tool_calls: [ponder] }))).toBe(false);
	expect(isSilentBotReply(botMessage({ status: "thinking" }, ""))).toBe(false);
	expect(isSilentBotReply(botMessage(undefined, ""))).toBe(false);
});

it("只做了一件事时一行说完，早先回复里核对的一步不显示", () => {
	render(
		view(
			botMessage({
				tool_calls: [
					{ name: "唱歌", icon: "music", status: "completed", duration_ms: 5000 },
					{ name: "核对有没有办到", icon: "check", status: "completed" },
				],
			}),
		),
	);
	expect(screen.queryByRole("button")).toBeNull();
	expect(screen.getByTestId("bot-reply").textContent).toContain("唱歌，5 秒");
	expect(screen.queryByText(/核对/)).toBeNull();
});

it("分头去做的事各占一行，回复中断后不再显示进行中", () => {
	const crew: BotToolCall = {
		id: "a",
		name: "分头查资料",
		icon: "agent",
		status: "running",
		tasks: [
			{ title: "查光照", status: "running", note: "联网检索：虎尾兰" },
			{ title: "查浇水", status: "running" },
			{ title: "查毒性", status: "completed", duration_ms: 2100 },
		],
	};
	const { rerender } = render(view(botMessage({ status: "thinking", tool_calls: [crew] }, "")));
	expect(screen.getByText("正在分头查资料")).toBeTruthy();
	expect(screen.getByText("联网检索：虎尾兰")).toBeTruthy();
	expect(screen.getByText("做完了")).toBeTruthy();
	rerender(view(botMessage({ status: "failed", tool_calls: [crew] }, "")));
	expect(screen.getAllByText("没有做完")).toHaveLength(2);
});

it("分头去做的事太多时先留正在做的，写明还有几件", () => {
	const tasks = ["甲", "乙", "丙", "丁", "戊"].map((title, index) => ({
		title,
		status: index < 3 ? ("completed" as const) : ("running" as const),
	}));
	const crew: BotToolCall = { id: "a", name: "分头查", status: "running", tasks };
	render(view(botMessage({ status: "thinking", tool_calls: [crew] }, "")));
	expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
		"丁正在想",
		"戊正在想",
		"还有 3 件",
	]);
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
	const button = screen.getByText("2 处出处").parentElement as HTMLElement;
	const icons = button.querySelectorAll("img");
	expect([...icons].map((icon) => icon.getAttribute("src"))).toEqual([
		"/mofubot/v1/icons/www.a.example",
		"/mofubot/v1/icons/b.example",
	]);
	fireEvent.load(icons[0]);
	fireEvent.error(icons[1]);
	expect(button.querySelectorAll("img")).toHaveLength(1);
	expect(button.textContent).toBe("B2 处出处");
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
	expect(screen.getByRole("status").textContent).toBe("中间断线了，后面没收到");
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
	expect(screen.getByRole("button", { name: "想了一下，web_search、web_fetch" })).toBeTruthy();
	for (const text of ["分析问题", '{"q":"violet"}', "三条结果", "（连接超时）"]) {
		expect(screen.getByText(text)).toBeTruthy();
	}
});

it("没有给出内容的短暂思考也写进小结", () => {
	const brief = { ...thought, text: undefined, duration_ms: 400 };
	render(view(botMessage({ tool_calls: [brief, search] })));
	expect(screen.getByRole("button", { name: "想了一下，看了 1 处" })).toBeTruthy();
});

it("刚到达的回复逐步写出，写完才列出来源", async () => {
	markMessageArrived("reply-1");
	render(view(botMessage({ tool_calls: [search] }, "虎尾兰喜欢散射光，冬天少浇水。")));
	expect(screen.queryByText("虎尾兰喜欢散射光，冬天少浇水。")).toBeNull();
	expect(screen.queryByText("1 处出处")).toBeNull();
	await screen.findByText("虎尾兰喜欢散射光，冬天少浇水。", {}, { timeout: 3000 });
	expect(await screen.findByText("1 处出处")).toBeTruthy();
});

it("收起思考面板时在动画期保留宽度并在结束后隐藏，避免滚动高度暴涨", () => {
	vi.useFakeTimers();
	render(view(botMessage({ tool_calls: [thought] }, "正文")));
	const button = screen.getByRole("button", { name: "想了 8 秒" });
	const panel = document.getElementById(
		button.getAttribute("aria-controls") ?? "",
	) as HTMLElement;
	expect(panel.classList.contains("contain-size")).toBe(true);
	expect(panel.firstElementChild?.classList.contains("hidden")).toBe(true);

	fireEvent.click(button);
	expect(panel.className).toContain("[contain-intrinsic-inline-size:30rem]");
	expect(panel.firstElementChild?.classList.contains("hidden")).toBe(false);

	fireEvent.click(button);
	expect(panel.className).toContain("[contain-intrinsic-inline-size:30rem]");
	act(() => vi.advanceTimersByTime(300));
	expect(panel.classList.contains("contain-size")).toBe(true);
	expect(panel.firstElementChild?.classList.contains("hidden")).toBe(true);
	vi.useRealTimers();
});

it("流式回复代码块时，代码块上方的文字不会被渐变扫光", () => {
	vi.useFakeTimers();
	const prefix = "上面这段文字已经写完\n\n```ts\nconst a = 1;\n";
	const { rerender } = render(
		view({
			...botMessage({ status: "streaming", revision: 1 }, prefix),
			id: "reply-code-fade",
		}),
	);
	rerender(
		view({
			...botMessage(
				{ status: "streaming", revision: 2 },
				`${prefix}const b = 2;\nconst c = 3;\n`,
			),
			id: "reply-code-fade",
		}),
	);
	act(() => vi.advanceTimersByTime(160));
	const paragraph = screen.getByText("上面这段文字已经写完").closest("p");
	expect(paragraph?.textContent).toBe("上面这段文字已经写完");
	expect(paragraph?.querySelector('span[style*="opacity"]')).toBeNull();
	vi.useRealTimers();
});

it("客户端时钟快于服务端时，只要持续收到新修订就不误判为停下", () => {
	const skewed = new Date(Date.now() - 180_000).toISOString();
	const { rerender } = render(
		view(botMessage({ status: "streaming", revision: 1, updated_at: skewed }, "第一段")),
	);
	expect(screen.getByRole("status").textContent).toBe("中间断线了，后面没收到");
	rerender(
		view(botMessage({ status: "streaming", revision: 2, updated_at: skewed }, "第一段第二段")),
	);
	expect(screen.getByRole("status").textContent).toBe("正在回复");
});

it("后台设为默认展开时直接看得到思考，自己收起以后保持收起", () => {
	const reply = { tool_calls: [thought, search], thinking_default_expanded: true };
	const { rerender } = render(view(botMessage(reply)));
	const [summary] = screen.getAllByRole("button", { expanded: true });
	expect(screen.getByText("先查一下").closest("[inert]")).toBeNull();
	fireEvent.click(summary);
	rerender(view(botMessage({ ...reply, revision: 2 })));
	expect(summary.getAttribute("aria-expanded")).toBe("false");
});

/** 自己叫来的回复，能停下、能回话。 */
function mineView(message: ChatMessage, answers: ReadonlyMap<string, string> = new Map()) {
	const actions = {
		forward: vi.fn(),
		pinnedIDs: new Set<string>(),
		answer: vi.fn(),
		canStopAny: false,
		openWork: vi.fn(),
		hold: () => () => {},
	} satisfies MessageActions;
	const ui = (viewerID: string) => (
		<MessageActionsProvider value={actions}>
			<MessageAnswersProvider value={answers}>
				<BotReplyMessage
					message={{
						...message,
						id: "reply-2",
						reply_to: {
							id: "q",
							sender: { ...message.sender, id: "viewer-1" },
							type: "text",
							is_deleted: false,
						},
					}}
					viewerID={viewerID}
				/>
			</MessageAnswersProvider>
		</MessageActionsProvider>
	);
	return { actions, ui };
}

const PATH = "/chat/conversations/conversation-1/messages/reply-2";

it("叫它来的人能让它停下，停下后可以接着做", async () => {
	const running = mineView(botMessage({ status: "thinking", stoppable: true }, ""));
	const { rerender } = render(running.ui("viewer-1"));
	fireEvent.click(screen.getByRole("button", { name: "停下" }));
	await vi.waitFor(() => expect(api.apiPost).toHaveBeenCalledWith(`${PATH}/stop`));
	rerender(running.ui("other"));
	expect(screen.queryByRole("button", { name: "停下" }), "别人不能停").toBeNull();

	const stopped = mineView(botMessage({ status: "failed", stopped_by_user: true }, "一半"));
	rerender(stopped.ui("viewer-1"));
	expect(screen.getByRole("status").textContent).toBe("停在这里了");
	fireEvent.click(screen.getByRole("button", { name: "接着做" }));
	expect(stopped.actions.answer.mock.calls[0][1]).toBe("接着做");
	rerender(stopped.ui("other"));
	expect(screen.queryByRole("button", { name: "接着做" })).toBeNull();
});

it("反问时选一个答案就发出去，选过以后只留下那一个", () => {
	const message = botMessage({ choices: [{ title: "周六", detail: "人少" }, { title: "周日" }] });
	const { actions, ui } = mineView(message);
	const { rerender } = render(ui("other"));
	expect(screen.getByRole<HTMLButtonElement>("button", { name: /周六/ }).disabled).toBe(true);
	rerender(ui("viewer-1"));
	fireEvent.click(screen.getByRole("button", { name: /周六/ }));
	expect(actions.answer.mock.calls[0][1]).toBe("周六");
	expect(screen.queryByRole("button", { name: "周日" })).toBeNull();

	cleanup();
	render(mineView(message, new Map([["reply-2", "都不行"]])).ui("viewer-1"));
	expect(screen.queryByRole("button")).toBeNull();
});

it("等同意的事只有提要求的人能决定", async () => {
	const approval = {
		id: "a/1",
		title: "推到 dev",
		command: "git push origin dev",
		expires_at: new Date(Date.now() + 60_000).toISOString(),
	};
	const { ui } = mineView(botMessage({ status: "streaming", approval }, "改好了"));
	const { rerender } = render(ui("other"));
	expect(screen.getByText("等你点头")).toBeTruthy();
	expect(screen.getByText("等提要求的人点头")).toBeTruthy();
	rerender(ui("viewer-1"));
	fireEvent.click(screen.getByRole("button", { name: "这次对话都同意" }));
	expect(await screen.findByText("同意了，这次对话里不再问")).toBeTruthy();
	expect(api.apiPost).toHaveBeenCalledWith(`${PATH}/approvals/a%2F1`, { decision: "always" });
});

it("命令输出收起时只看最后几行，改动合成一张卡，展开写着用量", () => {
	const lines = Array.from({ length: 8 }, (_, index) => `第 ${index + 1} 行`);
	const { actions, ui } = mineView(
		botMessage({
			model: "某模型",
			tokens: 18_000,
			duration_ms: 80_000,
			tool_calls: [
				{
					id: "r",
					name: "跑测试",
					icon: "run",
					detail: "go test",
					status: "completed",
					output: lines.join("\n"),
					omitted: 40,
				},
				{
					id: "e",
					name: "改文件",
					icon: "edit",
					status: "completed",
					files: [{ path: "api/list.go", added: 5, removed: 3, diff: "+新\n-旧" }],
				},
				{
					id: "p",
					name: "列计划",
					icon: "plan",
					status: "completed",
					plan: [{ title: "量一量", status: "completed" }, { title: "改掉它" }],
				},
			],
		}),
	);
	render(ui("viewer-1"));
	fireEvent.click(screen.getByRole("button", { name: "运行 1 次，改了 1 个文件，列计划" }));
	expect(screen.getByText("某模型，1 分 20 秒，用了 1.8 万 token")).toBeTruthy();
	expect(screen.queryByText("第 3 行")).toBeNull();
	expect(screen.getByText("第 4 行")).toBeTruthy();
	expect(screen.getByText("（做完了）")).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "看全部 48 行" }));
	expect(actions.openWork).toHaveBeenLastCalledWith(expect.anything(), { step: "r" });
	fireEvent.click(screen.getByRole("button", { name: /改了 1 个文件list\.go/ }));
	expect(actions.openWork).toHaveBeenLastCalledWith(expect.anything(), { tab: "files" });
});
