/**
 * MessageBubble 组件测试
 *
 * 回归：图片消息正文保留 ![img:id] 占位符，气泡渲染端把占位符还原为内联图片，
 * 实现与输入框一致的图文环绕；旧格式纯文字说明兼容前置渲染。
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	act,
	cleanup,
	createEvent,
	fireEvent,
	render as renderBare,
	screen,
	waitFor,
} from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type MessageActions, MessageActionsProvider } from "../../hooks/use-message-actions";
import type { OutgoingMessage } from "../../model/chat-outbox";
import type { ChatMessage, ChatReadPosition, ConversationKind } from "../../model/types";
import { MessageBubble, type MessageBubbleProps } from "../MessageBubble";
import { MessageReadersProvider } from "../MessageReaders";

vi.mock("@tanstack/react-router", () => ({
	useHydrated: () => true,
	Link: ({
		to,
		params,
		children,
		...props
	}: {
		to: string;
		params?: { username?: string };
		children: ReactNode;
		"aria-label"?: string;
		className?: string;
	}) => (
		<a {...props} href={params?.username ? `/users/${params.username}` : to}>
			{children}
		</a>
	),
}));

const receiptMocks = vi.hoisted(() => ({
	positions: [] as ChatReadPosition[],
}));

vi.mock("../../api/queries", () => ({
	useAddChatMessageReaction: () => ({ mutate: vi.fn(), isPending: false }),
	useRemoveChatMessageReaction: () => ({ mutate: vi.fn(), isPending: false }),
	useEditChatMessage: () => ({ mutate: vi.fn(), isPending: false }),
	useChatReadPositions: () => ({ data: receiptMocks.positions }),
	useChatMembers: () => ({ data: [] }),
	useChatMessages: () => ({ data: undefined }),
}));
vi.mock("@entities/media/hooks/use-chunked-upload", () => ({
	useChunkedUpload: () => ({ uploadFile: vi.fn() }),
}));

vi.mock("@features/emojis/api/queries", () => ({
	useAllEmojis: () => ({ data: [], isLoading: false }),
	useEmojiCatalog: () => ({ data: [], isLoading: false }),
}));

vi.mock("@features/customemoji/api/queries", () => ({
	useMyCustomEmojis: () => ({ data: [], isLoading: false }),
}));

vi.mock("@features/emojis/api/mutations", () => ({
	useUploadEmoji: () => ({ mutate: vi.fn(), isPending: false }),
}));

const sender = {
	id: "u_1",
	username: "alice",
	display_name: "Alice",
	avatar_url: "",
};

const media = {
	id: "media-1",
	url: "https://cdn.example.com/a.png",
	mime_type: "image/png",
	size: 1,
};

function imageMessage(content?: string): ChatMessage {
	return {
		id: "m_img",
		conversation_id: "c_1",
		sender,
		type: "image",
		content,
		media: [media],
		reactions: [],
		is_deleted: false,
		created_at: "2026-08-25T08:00:00Z",
	};
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

const render = (ui: ReactElement) =>
	renderBare(ui, {
		wrapper: ({ children }: { children: ReactNode }) => (
			<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
		),
	});

function renderBubble(
	message: ChatMessage,
	onImage: MessageBubbleProps["onImage"] = () => {},
	conversationKind: ConversationKind = "direct",
	currentUserID = "u_1",
	sending?: Pick<OutgoingMessage, "status" | "progress" | "error">,
	onRetry?: () => void,
) {
	return render(
		<MessageReadersProvider
			conversationID="c_1"
			currentUserID={currentUserID}
			messages={[message]}
		>
			<MessageBubble
				animateIn={false}
				conversationKind={conversationKind}
				currentUserID={currentUserID}
				emoteMap={{}}
				highlighted={false}
				message={message}
				sending={sending}
				onRetry={onRetry}
				messageRef={() => {}}
				onImage={onImage}
				showSender
				showSenderName
			/>
		</MessageReadersProvider>,
	);
}

async function openMessageActions() {
	fireEvent.click(screen.getByRole("button", { name: "消息操作" }));
	await screen.findByRole("menu");
}

afterEach(() => cleanup());

describe("MessageBubble", () => {
	it("歌曲分享在气泡内保留配文、歌曲资料与可访问名称", () => {
		const message: ChatMessage = {
			...imageMessage(undefined),
			sender: { ...sender, is_bot: true },
			type: "music_share",
			content: "下雨天的话，听这首吧。",
			media: undefined,
			music_share: {
				track_id: "347230",
				title: "雨の日",
				artists: ["歌手 A", "歌手 B"],
				duration_ms: 297000,
				cover_url: "https://example.com/cover.jpg",
			},
		};
		renderBubble(message, () => {}, "direct", "u_2");

		expect(screen.getByText("下雨天的话，听这首吧。")).toBeTruthy();
		expect(screen.getByText("雨の日").closest("[data-chat-bubble]")?.textContent).toContain(
			"下雨天的话，听这首吧。",
		);
		expect(screen.getByText("歌手 A / 歌手 B · 4:57")).toBeTruthy();
		expect(screen.getByRole("group", { name: "歌曲：雨の日 - 歌手 A / 歌手 B" })).toBeTruthy();
		expect(screen.getByText("灵伴")).toBeTruthy();
	});

	it("群聊消息头展示来源站点身份徽标与房间管理员标识", () => {
		const message: ChatMessage = {
			...imageMessage("大家好"),
			type: "text",
			media: undefined,
			sender: {
				...sender,
				federation_id: "alice@peer.example",
				site_badges: [{ label: "超管", tone: "warning" }],
			},
		};
		render(
			<MessageBubble
				animateIn={false}
				conversationKind="room"
				currentUserID="u_2"
				emoteMap={{}}
				highlighted={false}
				message={message}
				messageRef={() => {}}
				onImage={() => {}}
				senderRole="admin"
				showSender
				showSenderName
			/>,
		);
		expect(screen.getByText("超管")).toBeTruthy();
		expect(screen.getByText("房管")).toBeTruthy();
		expect(screen.getByText("peer.example")).toBeTruthy();
	});

	it("歌曲只有空白配文时气泡里只有引用和卡片", () => {
		const { container } = renderBubble({
			...imageMessage(" \n "),
			type: "music_share",
			media: undefined,
			music_share: {
				track_id: "347230",
				title: "雨の日",
				artists: [],
				duration_ms: 297000,
				cover_url: "",
			},
			reply_to: { id: "ref", sender, type: "text", content: "听什么", is_deleted: false },
		});
		expect(screen.getByText("听什么")).toBeTruthy();
		expect(screen.getByText("雨の日")).toBeTruthy();
		const bubble = container.querySelector("[data-chat-bubble]");
		expect(bubble?.getAttribute("data-fill")).toBe("cards");
		expect(bubble?.textContent).toContain("听什么");
	});

	it.each([undefined, "请看"])("站内推文放在气泡里，没有配文时收窄留白：%s", (content) => {
		renderBubble({
			...imageMessage(content),
			type: "tweet_share",
			media: undefined,
			shared_tweet: { id: "t1", author: sender, content: "推文正文", is_deleted: false },
		});
		const bubble = screen.getByText("推文正文").closest("[data-chat-bubble]");
		expect(bubble?.getAttribute("data-fill")).toBe(content ? null : "cards");
		if (content) expect(bubble?.textContent).toContain(content);
	});

	it("Bot 历史文本使用独立卡片，凭据状态不影响身份标识", () => {
		const message: ChatMessage = {
			...imageMessage(undefined),
			sender: { ...sender, is_bot: true },
			type: "text",
			content: "| 项目 | 值 |\n| --- | --- |\n| A | 1 |",
			media: undefined,
			edited_at: "2026-09-23T10:00:00Z",
		};
		const { container } = renderBubble(message, () => {}, "direct", "u_2");
		expect(screen.getByText("灵伴")).toBeTruthy();
		expect(container.querySelector("table")?.textContent).toContain("A1");
		expect(container.textContent).not.toContain("已编辑");
	});

	it("图片消息占位符还原为内联图片，文字环绕且点击打开预览", () => {
		const onImage = vi.fn();
		const { container } = renderBubble(imageMessage("123![img:media-1]456"), onImage);

		const img = screen.getByAltText("聊天图片");
		const p = container.querySelector("p");
		expect(p?.childNodes[0]?.textContent).toBe("123");
		expect(p?.childNodes[2]?.textContent).toBe("456");
		fireEvent.click(img);
		expect(onImage).toHaveBeenCalledWith(media, img.closest("button"));
	});

	it("一条消息多图：全部占位符各自还原为对应媒体", () => {
		const onImage = vi.fn();
		const mediaB = { ...media, id: "media-2", url: "https://cdn.example.com/b.png" };
		const message = {
			...imageMessage("123![img:media-1]456![img:media-2]789"),
			media: [media, mediaB],
		};
		const { container } = renderBubble(message, onImage);

		const imgs = container.querySelectorAll("img[alt='聊天图片']");
		expect(imgs.length).toBe(2);
		expect(imgs[0]?.getAttribute("src")).toBe("https://cdn.example.com/a.png");
		expect(imgs[1]?.getAttribute("src")).toBe("https://cdn.example.com/b.png");
		const p = container.querySelector("p");
		expect(p?.textContent).toBe("123456789");
	});

	it.each([false, true])("图片表情在普通与 Bot 消息中均保留预览入口（Bot=%s）", (isBot) => {
		const onImage = vi.fn();
		const message: ChatMessage = {
			...imageMessage("[猫:emoji-1]"),
			type: "text",
			media: undefined,
			sender: { ...sender, is_bot: isBot },
			custom_emote: {
				"[猫:emoji-1]": {
					url: "/uploads/cat.png",
					gif_url: "/uploads/cat.gif",
					custom_emoji_id: "emoji-1",
					relation: "favorited",
				},
			},
		};
		renderBubble(message, onImage);
		const trigger = screen.getByRole("button", { name: "查看表情 [猫:emoji-1]" });
		const image = screen.getByAltText("[猫:emoji-1]");
		// 贴纸先显示静态图，悬停时才播放动图
		expect(image.getAttribute("src")).toBe("/uploads/cat.png");
		fireEvent.pointerEnter(trigger);
		expect(image.getAttribute("src")).toBe("/uploads/cat.gif");
		expect(image.getAttribute("data-relation")).toBe("favorited");
		fireEvent.contextMenu(image);
		expect(onImage).not.toHaveBeenCalled();
		fireEvent.click(trigger);
		expect(onImage).toHaveBeenCalledWith(
			{ url: "/uploads/cat.gif", thumbnail: "/uploads/cat.gif" },
			trigger,
		);
	});

	it("旧格式纯文字说明前置占位符内联渲染", () => {
		renderBubble(imageMessage("123123"));

		expect(screen.getByAltText("聊天图片")).toBeTruthy();
		expect(screen.getByText("123123")).toBeTruthy();
	});

	it("无说明图片消息只渲染内联图片，不泄漏占位符", () => {
		const { container } = renderBubble(imageMessage(undefined));

		expect(screen.getByAltText("聊天图片")).toBeTruthy();
		expect(container.textContent).not.toContain("![img:");
	});

	// 回归：回复预览没有 custom_emote 解析结果可查，自定义/系统表情占位符必须剥离，
	// 否则裸吐 [name:uuid] 形状的 token 文本（见 ReplyPreview）。
	it("回复预览剥离表情占位符，不泄漏裸 token 文本", () => {
		const message = imageMessage("123123");
		message.reply_to = {
			id: "m_ref",
			sender: { id: "u_2", username: "bob", display_name: "Bob", avatar_url: "" },
			type: "text",
			content: "你好[1:00000000-0000-0000-0000-000000000001]世界",
			is_deleted: false,
		};

		renderBubble(message);

		expect(screen.getByText("你好世界")).toBeTruthy();
		expect(screen.queryByText(/\[1:/)).toBeNull();
	});

	it("提及占位符渲染成跳用户主页的链接，展示当前显示名", () => {
		const peerID = "00000000-0000-0000-0000-000000000002";
		const message = imageMessage(undefined);
		message.type = "text";
		message.media = undefined;
		message.content = `@(bob:${peerID}) 看下`;
		message.mentions = {
			[`@(bob:${peerID})`]: {
				id: peerID,
				username: "bob",
				display_name: "Bob",
				avatar_url: "",
			},
		};

		const { container } = renderBubble(message);

		const chip = container.querySelector("a[data-mention]");
		expect(chip?.textContent).toBe("@Bob");
		expect(chip?.getAttribute("href")).toBe("/users/bob");
		expect(container.textContent).not.toContain("@(bob:");
	});

	it("提到本人的占位符带 data-mention-self 标记（高亮依据）", () => {
		const selfID = "00000000-0000-0000-0000-00000000000a";
		const message = imageMessage(undefined);
		message.type = "text";
		message.media = undefined;
		message.content = `@(alice:${selfID}) 在吗`;
		message.mentions = {
			[`@(alice:${selfID})`]: {
				id: selfID,
				username: "alice",
				display_name: "Alice",
				avatar_url: "",
			},
		};

		const { container } = renderBubble(message, () => {}, "direct", selfID);

		expect(container.querySelector("[data-mention-self]")).toBeTruthy();
	});

	it("mentions 查不到的占位符退化为 @username 文本，不裸吐 token", () => {
		const message = imageMessage(undefined);
		message.type = "text";
		message.media = undefined;
		message.content = "@(ghost:00000000-0000-0000-0000-000000000009) 还在？";

		const { container } = renderBubble(message);

		expect(container.textContent).toContain("@ghost");
		expect(container.textContent).not.toContain("@(ghost:");
	});
});

describe("MessageBubble 消息编辑", () => {
	function textMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
		return {
			id: "m_txt",
			conversation_id: "c_1",
			sender,
			type: "text",
			content: "原始内容",
			reactions: [],
			is_deleted: false,
			created_at: "2026-08-25T08:00:00Z",
			...overrides,
		};
	}

	it("自己的消息有编辑入口，他人消息没有", async () => {
		renderBubble(textMessage());
		await openMessageActions();
		expect(screen.getByRole("menuitem", { name: "编辑" })).toBeTruthy();
		cleanup();

		renderBubble(
			textMessage({
				sender: { id: "u_2", username: "bob", display_name: "Bob", avatar_url: "" },
			}),
		);
		await openMessageActions();
		expect(screen.queryByRole("menuitem", { name: "编辑" })).toBeNull();
	});

	it("音乐与推文分享卡片不提供编辑入口", async () => {
		renderBubble(
			textMessage({
				type: "music_share",
				content: "",
				music_share: {
					track_id: "347230",
					title: "雨の日",
					artists: ["歌手"],
					duration_ms: 297000,
					cover_url: "",
				},
			}),
		);
		await openMessageActions();
		expect(screen.queryByRole("menuitem", { name: "编辑" })).toBeNull();
		cleanup();

		renderBubble(
			textMessage({
				type: "tweet_share",
				content: "",
				shared_tweet: { id: "t1", author: sender, content: "推文正文", is_deleted: false },
			}),
		);
		await openMessageActions();
		expect(screen.queryByRole("menuitem", { name: "编辑" })).toBeNull();
	});

	it("点击编辑进入内联编辑模式，Esc 退出还原气泡", async () => {
		const { container } = renderBubble(textMessage());

		await openMessageActions();
		fireEvent.click(screen.getByRole("menuitem", { name: "编辑" }));
		const editor = await screen.findByRole("textbox");
		expect(screen.getByLabelText("保存编辑")).toBeTruthy();

		fireEvent.keyDown(editor, { key: "Escape" });
		expect(container.querySelector('[contenteditable="true"]')).toBeNull();
		expect(screen.getByText("原始内容")).toBeTruthy();
	});

	// 回归：编辑框此前不自动 focus，用户点完编辑还得再点一次输入框才能改字。
	it("进入编辑模式后输入框自动聚焦，光标落在正文末尾", async () => {
		renderBubble(textMessage());

		await openMessageActions();
		fireEvent.click(screen.getByRole("menuitem", { name: "编辑" }));
		const editor = await screen.findByRole("textbox");
		await waitFor(() => expect(document.activeElement).toBe(editor));

		const selection = window.getSelection();
		expect(selection?.isCollapsed).toBe(true);
		const range = selection?.getRangeAt(0);
		expect(range?.startContainer).toBe(editor);
		expect(range?.startOffset).toBe(editor.childNodes.length);
	});
});
describe("MessageBubble 已读回执", () => {
	const bob = { id: "u_2", username: "bob", display_name: "Bob", avatar_url: "" };

	function receiptMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
		return {
			id: "m_rr",
			conversation_id: "c_1",
			sender,
			type: "text",
			content: "内容",
			reactions: [],
			is_deleted: false,
			created_at: "2026-08-25T08:00:00Z",
			...overrides,
		};
	}

	const readTo = (at: string): ChatReadPosition => ({
		user: bob,
		last_message_id: "m_read",
		last_message_at: at,
		read_at: "2026-08-25T09:00:00Z",
	});

	afterEach(() => {
		receiptMocks.positions = [];
	});

	it("私聊：对方读到这条时头像停在旁边，菜单写明已读或未读", async () => {
		receiptMocks.positions = [readTo("2026-08-25T08:30:00Z")];
		renderBubble(receiptMessage());
		expect(screen.getByRole("button", { name: "Bob读到这里" })).toBeTruthy();
		await openMessageActions();
		expect(screen.getByText(/，已读/)).toBeTruthy();

		cleanup();
		receiptMocks.positions = [readTo("2026-08-25T07:30:00Z")];
		renderBubble(receiptMessage());
		expect(screen.queryByRole("button", { name: /读到这里/ })).toBeNull();
		await openMessageActions();
		expect(screen.getByText(/，未读/)).toBeTruthy();
	});

	it("他人消息不显示谁读到了", async () => {
		receiptMocks.positions = [readTo("2026-08-25T08:30:00Z")];
		renderBubble(receiptMessage({ sender: bob }));
		expect(screen.queryByRole("button", { name: /读到这里/ })).toBeNull();
		await openMessageActions();
		expect(screen.queryByText(/已读|未读/)).toBeNull();
	});

	it("房间：点头像弹出已读成员名单", async () => {
		receiptMocks.positions = [readTo("2026-08-25T08:30:00Z")];
		renderBubble(receiptMessage(), () => {}, "room");
		fireEvent.click(screen.getByRole("button", { name: "Bob读到这里" }));
		expect(await screen.findByText("1 人读过")).toBeTruthy();
		expect(screen.getByText("Bob")).toBeTruthy();
	});
});

it("待发送图片显示进度并隐藏编辑与已读，失败原因可通过键盘提示查看并原地重试", async () => {
	const message = imageMessage("配图");
	renderBubble(message, undefined, "direct", "u_1", { status: "uploading", progress: 42 });
	expect(screen.getByRole("status").textContent).toContain("图片上传中 42%");
	expect(screen.queryByRole("button", { name: "编辑消息" })).toBeNull();
	expect(screen.queryByRole("button", { name: "消息操作" })).toBeNull();
	cleanup();
	const retry = vi.fn();
	render(
		<MessageBubble
			animateIn={false}
			conversationKind="direct"
			currentUserID="u_1"
			emoteMap={{}}
			highlighted={false}
			message={message}
			sending={{
				status: "failed",
				progress: 42,
				error: "图片上传失败：请求超时，请稍后重试",
			}}
			onRetry={retry}
			messageRef={() => {}}
			onImage={() => {}}
			showSender
			showSenderName
		/>,
	);
	fireEvent.focus(screen.getByRole("button", { name: "重新发送" }));
	expect((await screen.findByRole("tooltip")).textContent).toContain(
		"图片上传失败：请求超时，请稍后重试",
	);
	fireEvent.click(screen.getByRole("button", { name: "重新发送" }));
	expect(retry).toHaveBeenCalledOnce();
	expect(screen.getByText("配图")).toBeTruthy();
});

it("联邦图片消息使用含 @domain 的媒体 ID 渲染为图片而非 mailto 占位符文本", () => {
	const media = {
		id: "lxq-4dc485ed-925b-4366-ba40-c0cfc8ee123d@lxq.info",
		url: "/api/v1/chat/conversations/c_1/messages/m_fed/federated-media/lxq-4dc485ed-925b-4366-ba40-c0cfc8ee123d%40lxq.info",
		mime_type: "image/png",
		size: 40738,
	};
	const { container } = renderBubble({
		...imageMessage(""),
		id: "m_fed",
		media: [media],
	});
	const img = container.querySelector("img");
	expect(img?.getAttribute("src")).toBe(media.url);
	expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
	expect(container.textContent).not.toContain("![img:");
});

it("单图与多图放在留白收窄的气泡里，多图以堆叠切换呈现并支持打开整组预览", () => {
	const onImage = vi.fn();
	const onImages = vi.fn();
	const { container, rerender } = render(
		<MessageBubble
			animateIn={false}
			conversationKind="direct"
			currentUserID="u_1"
			emoteMap={{}}
			highlighted={false}
			message={imageMessage("")}
			messageRef={() => {}}
			onImage={onImage}
			onImages={onImages}
			showSender
			showSenderName
		/>,
	);
	expect(container.querySelector('[data-chat-standalone-media="image"]')).not.toBeNull();
	expect(container.querySelector("[data-chat-bubble]")?.getAttribute("data-fill")).toBe("media");
	fireEvent.click(screen.getByRole("button", { name: "查看图片" }));
	expect(onImage).toHaveBeenCalledWith(media, expect.any(HTMLElement));

	const mediaB = { ...media, id: "media-2", url: "https://cdn.example.com/b.png" };
	rerender(
		<MessageBubble
			animateIn={false}
			conversationKind="direct"
			currentUserID="u_1"
			emoteMap={{}}
			highlighted={false}
			message={{ ...imageMessage(""), media: [media, mediaB] }}
			messageRef={() => {}}
			onImage={onImage}
			onImages={onImages}
			showSender
			showSenderName
		/>,
	);
	expect(container.querySelector('[data-chat-standalone-media="gallery"]')).not.toBeNull();
	expect(container.querySelector("[data-chat-bubble]")?.getAttribute("data-fill")).toBe("media");
	expect(container.querySelector("[data-photo-stack]")).not.toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "聊天图片 1" }));
	expect(onImages).toHaveBeenCalledWith([media, mediaB], 0, expect.any(HTMLElement));
});

it("只发 1–4 个表情时脱去气泡并按两档放大，超过 4 个或混有文字时留在气泡里", () => {
	const onImage = vi.fn();
	const emoteMap = {
		"[猫猫头]": {
			url: "https://cdn.example.com/cat.webp",
			custom_emoji_id: "ce_1",
			relation: "favorited" as const,
		},
		"[2233娘_喝茶]": {
			url: "https://cdn.example.com/tea.png",
			size: 2,
		},
		"[tv_可爱]": {
			url: "https://cdn.example.com/tv.png",
			size: 1,
		},
		"[拼]": {
			url: "https://cdn.example.com/piece.png",
			size: 2,
			combinable: true,
		},
	};

	const renderCase = (message: ChatMessage) =>
		render(
			<MessageBubble
				animateIn={false}
				conversationKind="direct"
				currentUserID="u_1"
				emoteMap={emoteMap}
				highlighted={false}
				message={message}
				messageRef={() => {}}
				onImage={onImage}
				showSender
				showSenderName
			/>,
		);
	const textMsg = (content: string): ChatMessage => ({
		...imageMessage(content),
		type: "text",
		media: undefined,
	});
	const standalone = (view: ReturnType<typeof renderCase>) =>
		view.container.querySelector('[data-chat-standalone-media="emoji"]');

	// 1. 单发自定义表情：无气泡 120px，保留收藏菜单所需的 data-custom-emoji-id，键盘可聚焦
	const customView = renderCase(textMsg("[猫猫头]"));
	expect(standalone(customView)).not.toBeNull();
	expect(customView.container.querySelector("[data-chat-bubble]")).toBeNull();
	const customImg = customView.container.querySelector('img[data-custom-emoji-id="ce_1"]');
	expect(customImg?.getAttribute("data-relation")).toBe("favorited");
	expect(customImg?.className).toContain("size-30");
	const customButton = screen.getByRole("button", { name: "查看表情 [猫猫头]" });
	customButton.focus();
	expect(document.activeElement).toBe(customButton);
	customView.unmount();

	// 2. 单发系统大表情 (size=2)：同为贴纸 120px
	const largeView = renderCase(textMsg("[2233娘_喝茶]"));
	expect(standalone(largeView)?.querySelector("img")?.className).toContain("size-30");
	largeView.unmount();

	// 3. 单发 3 个小表情：无气泡 40px
	const smallView = renderCase(textMsg("[tv_可爱] [tv_可爱][tv_可爱]"));
	const smallImgs = standalone(smallView)?.querySelectorAll("img") ?? [];
	expect(smallImgs).toHaveLength(3);
	for (const img of smallImgs) expect(img.className).toContain("size-10");
	expect(smallView.container.querySelector("[data-chat-bubble]")).toBeNull();
	smallView.unmount();

	// 4. 两个贴纸：80px
	const pairView = renderCase(textMsg("[猫猫头][2233娘_喝茶]"));
	for (const img of standalone(pairView)?.querySelectorAll("img") ?? []) {
		expect(img.className).toContain("size-20");
	}
	pairView.unmount();

	// 5. 超过 4 个、混有文字或可拼接表情：留在气泡里按行内尺寸
	for (const content of [
		"[tv_可爱][tv_可爱][tv_可爱][tv_可爱][tv_可爱]",
		"好 [猫猫头]",
		"[拼][拼]",
	]) {
		const view = renderCase(textMsg(content));
		expect(standalone(view)).toBeNull();
		expect(view.container.querySelector("[data-chat-bubble]")).not.toBeNull();
		view.unmount();
	}

	// 6. 联邦贴纸消息：无气泡 120px
	const fedStickerView = renderCase({
		...imageMessage(""),
		media: [{ ...media, emoji_size: "sticker", alt: "挥手" }],
	});
	const fedSticker = fedStickerView.container.querySelector(
		'[data-chat-standalone-media="sticker"]',
	);
	expect(fedSticker).not.toBeNull();
	expect(fedSticker?.querySelector("img")?.className).toContain("size-30");
	expect(fedStickerView.container.querySelector("[data-chat-bubble]")).toBeNull();
});

it("自动账号的贴纸和单独的表情与普通成员一样不套气泡", () => {
	const bot = { ...sender, is_bot: true };
	const show = (message: ChatMessage) => {
		const { container, unmount } = render(
			<MessageBubble
				animateIn={false}
				conversationKind="direct"
				currentUserID="u_1"
				emoteMap={{
					"[猫猫头]": { url: "/uploads/cat.png", size: 2 },
				}}
				highlighted={false}
				message={{ ...message, sender: bot }}
				messageRef={() => {}}
				onImage={vi.fn()}
				showSender
				showSenderName
			/>,
		);
		const kind = container
			.querySelector("[data-chat-standalone-media]")
			?.getAttribute("data-chat-standalone-media");
		const bubble = container.querySelector("[data-chat-bubble]") !== null;
		unmount();
		return { kind, bubble };
	};
	const text = { ...imageMessage("[猫猫头]"), type: "text" as const, media: undefined };
	const reply = {
		thinking: "",
		tool_calls: [],
		revision: 1,
		updated_at: new Date().toISOString(),
	};
	expect(show({ ...imageMessage(""), media: [media] })).toEqual({ kind: "image", bubble: true });
	expect(show({ ...imageMessage(""), media: [{ ...media, emoji_size: "sticker" }] })).toEqual({
		kind: "sticker",
		bubble: false,
	});
	expect(show(text)).toEqual({ kind: "emoji", bubble: false });
	// 还在写的正文后面可能还有文字，先留在气泡里
	expect(show({ ...text, bot_reply: { ...reply, status: "thinking" } })).toEqual({
		kind: undefined,
		bubble: true,
	});
});

it("带配文的合并多图保留 PhotoStack 画廊并在下方展示配文，视频消息渲染播放器与放大入口", async () => {
	const onImage = vi.fn();
	const onImages = vi.fn();
	const onVideo = vi.fn();
	const mediaB = { ...media, id: "media-2", url: "https://cdn.example.com/b.png" };
	const { container, rerender } = render(
		<MessageBubble
			animateIn={false}
			conversationKind="direct"
			currentUserID="u_1"
			emoteMap={{}}
			highlighted={false}
			message={{ ...imageMessage("今日份合集"), media: [media, mediaB] }}
			messageRef={() => {}}
			onImage={onImage}
			onImages={onImages}
			onVideo={onVideo}
			showSender
			showSenderName
		/>,
	);
	expect(container.querySelector('[data-chat-standalone-media="gallery"]')).not.toBeNull();
	expect(container.querySelector("[data-photo-stack]")).not.toBeNull();
	expect(screen.getByText("今日份合集")).toBeTruthy();

	fireEvent.click(screen.getByRole("button", { name: /展开/ }));
	fireEvent.click(await screen.findByRole("button", { name: "查看第 2 张图片" }));
	expect(onImages).toHaveBeenCalledWith([media, mediaB], 1, expect.any(HTMLElement));
	fireEvent.click(screen.getByRole("button", { name: /收起/ }));
	await waitFor(() =>
		expect(screen.queryByRole("button", { name: "查看第 2 张图片" })).toBeNull(),
	);

	const videoMedia = {
		id: "video-1",
		url: "https://cdn.example.com/clip.mp4",
		mime_type: "video/mp4",
		size: 2048,
		alt: "演示片段",
	};
	rerender(
		<MessageBubble
			animateIn={false}
			conversationKind="direct"
			currentUserID="u_1"
			emoteMap={{}}
			highlighted={false}
			message={{
				...imageMessage("快看这段视频"),
				type: "video",
				media: [videoMedia],
			}}
			messageRef={() => {}}
			onImage={onImage}
			onImages={onImages}
			onVideo={onVideo}
			showSender
			showSenderName
		/>,
	);
	expect(container.querySelector('[data-chat-standalone-media="video"]')).not.toBeNull();
	const videoEl = container.querySelector("video");
	expect(videoEl?.getAttribute("src")).toBe(`${videoMedia.url}#t=0.001`);
	expect(videoEl?.controls, "不出现浏览器原生控件").toBe(false);
	expect(screen.getByText("快看这段视频")).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "放大查看视频" }));
	expect(onVideo).toHaveBeenCalledWith(
		videoMedia,
		expect.objectContaining({ origin: expect.any(HTMLElement), time: 0, playing: true }),
	);

	const inlineEmojiMedia = {
		id: "fed-emoji-1",
		url: "https://cdn.example.com/emoji.png",
		mime_type: "image/png",
		size: 128,
		emoji_size: "inline" as const,
		alt: "开心",
	};
	rerender(
		<MessageBubble
			animateIn={false}
			conversationKind="direct"
			currentUserID="u_1"
			emoteMap={{}}
			highlighted={false}
			message={{
				...imageMessage("太酷了 ![img:fed-emoji-1]"),
				type: "video",
				media: [videoMedia, inlineEmojiMedia],
			}}
			messageRef={() => {}}
			onImage={onImage}
			onImages={onImages}
			onVideo={onVideo}
			showSender
			showSenderName
		/>,
	);
	expect(container.querySelector('[data-chat-standalone-media="video"]')).not.toBeNull();
	expect(container.querySelector("video")?.getAttribute("src")).toBe(`${videoMedia.url}#t=0.001`);
	const captionEmoji = container.querySelector('img[src="https://cdn.example.com/emoji.png"]');
	expect(captionEmoji).not.toBeNull();
	expect(container.textContent).toContain("太酷了");
	expect(container.textContent).not.toContain("![img:fed-emoji-1]");
});

it("文字与链接混发时卡片置入气泡并隐藏裸 URL，只有链接时气泡收窄留白，三个以上叠成一摞", () => {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	client.setQueryData(["external-tweets", "2131630131819217303"], {
		id: "ext-1",
		source_id: "2131630131819217303",
		canonical_url: "https://x.com/i/status/2131630131819217303",
		availability: "unavailable",
	});
	client.setQueryData(["github", "repo", "vod-studio/violet"], {
		description: "Violet blog platform",
		language: "TypeScript",
		stars: 100,
		forks: 10,
	});
	client.setQueryData(["link-previews", "https://example.com/"], {
		url: "https://example.com/",
		card: { title: "Example", description: "Demo site", site_name: "example.com" },
		pending: false,
	});

	const tweetUrl = "https://x.com/StudioNoGimmick/status/2131630131819217303?s=20";
	const mixed: ChatMessage = {
		...imageMessage(`${tweetUrl}\n试试能解析吗`),
		type: "text",
		media: undefined,
	};
	const { container, rerender } = render(
		<QueryClientProvider client={client}>
			<MessageBubble
				animateIn={false}
				conversationKind="direct"
				currentUserID="u_1"
				emoteMap={{}}
				highlighted={false}
				message={mixed}
				messageRef={() => {}}
				onImage={() => {}}
				showSender
				showSenderName
			/>
		</QueryClientProvider>,
	);
	const bubble = container.querySelector("[data-chat-bubble]");
	expect(bubble).not.toBeNull();
	expect(bubble?.textContent).toContain("试试能解析吗");
	expect(bubble?.textContent).not.toContain(tweetUrl);
	const tweetCardWrap = bubble?.querySelector('[data-chat-link-kind="tweet"]');
	expect(tweetCardWrap).not.toBeNull();
	expect(tweetCardWrap?.className).toContain("w-112");
	expect(
		screen.getByText("X 推文 · 2131630131819217303").closest("a")?.getAttribute("href"),
	).toBe(tweetUrl);

	for (const caption of ["https://example.com", "![img:media-1]\nhttps://example.com"]) {
		rerender(
			<QueryClientProvider client={client}>
				<MessageBubble
					animateIn={false}
					conversationKind="direct"
					currentUserID="u_1"
					emoteMap={{}}
					highlighted={false}
					message={imageMessage(caption)}
					messageRef={() => {}}
					onImage={() => {}}
					showSender
					showSenderName
				/>
			</QueryClientProvider>,
		);
		expect(screen.getAllByAltText("聊天图片")).toHaveLength(1);
		expect(screen.getByText("Example")).toBeTruthy();
		expect(container.querySelector("[data-chat-bubble]")?.getAttribute("data-fill")).toBe(
			"media",
		);
	}

	const multiLinksOnly: ChatMessage = {
		...imageMessage(`${tweetUrl}\nhttps://github.com/VOD-Studio/violet\nhttps://example.com`),
		type: "text",
		media: undefined,
	};
	rerender(
		<QueryClientProvider client={client}>
			<MessageBubble
				animateIn={false}
				conversationKind="direct"
				currentUserID="u_1"
				emoteMap={{}}
				highlighted={false}
				message={multiLinksOnly}
				messageRef={() => {}}
				onImage={() => {}}
				showSender
				showSenderName
			/>
		</QueryClientProvider>,
	);
	expect(container.querySelector("[data-chat-bubble]")?.getAttribute("data-fill")).toBe("cards");
	expect(container.querySelector('[data-chat-link-cards="bubble"]')).not.toBeNull();
	expect(container.querySelector("[data-chat-link-deck]")).not.toBeNull();
	expect(screen.getByText("Violet blog platform")).toBeTruthy();

	client.setQueryData(["music", "song", "347230"], {
		id: "347230",
		name: "雨の日",
		artists: [{ id: "1", name: "歌手 A" }],
		album: { id: "2", name: "雨专辑", cover_url: "https://example.com/cover.jpg" },
		duration_ms: 297000,
	});
	const federatedMusic: ChatMessage = {
		...imageMessage("[分享歌曲] 雨の日 - 歌手 A\nhttps://music.163.com/song?id=347230"),
		type: "text",
		media: undefined,
	};
	rerender(
		<QueryClientProvider client={client}>
			<MessageBubble
				animateIn={false}
				conversationKind="direct"
				currentUserID="u_1"
				emoteMap={{}}
				highlighted={false}
				message={federatedMusic}
				messageRef={() => {}}
				onImage={() => {}}
				showSender
				showSenderName
			/>
		</QueryClientProvider>,
	);
	const musicBubble = container.querySelector("[data-chat-bubble]");
	expect(musicBubble).not.toBeNull();
	expect(musicBubble?.textContent).toContain("[分享歌曲] 雨の日 - 歌手 A");
	expect(musicBubble?.textContent).not.toContain("https://music.163.com/song?id=347230");
	expect(musicBubble?.querySelector('[data-chat-link-kind="music"]')).not.toBeNull();
	expect(screen.getByRole("group", { name: "歌曲：雨の日 - 歌手 A" })).toBeTruthy();
});

describe("MessageBubble 移动端消息操作", () => {
	function plainMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
		return {
			id: "m_touch",
			conversation_id: "c_1",
			sender,
			type: "text",
			content: "手机端测试消息",
			reactions: [],
			is_deleted: false,
			created_at: "2026-12-22T12:00:00Z",
			...overrides,
		};
	}

	it("旁边的按钮只在鼠标悬停或键盘聚焦时出现，触屏不会误触", () => {
		renderBubble(plainMessage());
		const bar = screen.getByRole("toolbar", { name: "消息操作栏" });
		expect(bar.className).toContain("opacity-0");
		expect(bar.className).toContain("pointer-fine:group-hover/message:opacity-100");
		expect(bar.className).not.toMatch(/(^|\s)group-hover/);
		expect(bar.parentElement?.className).toContain("pointer-events-none");
	});

	function touchPointer(
		target: Element,
		type: "pointerDown" | "pointerMove",
		clientX: number,
		clientY: number,
	) {
		const event = createEvent[type](target, { clientX, clientY });
		Object.defineProperty(event, "pointerType", { value: "touch" });
		fireEvent(target, event);
	}

	it("触屏长按打开菜单并带回应托盘；明显滑动则取消长按", async () => {
		vi.useFakeTimers();
		try {
			renderBubble(plainMessage());
			const article = screen.getByTestId("chat-message-m_touch");

			// 滑动超过抖动阈值取消长按，不误弹菜单
			touchPointer(article, "pointerDown", 50, 100);
			expect(vi.getTimerCount()).toBe(1);
			touchPointer(article, "pointerMove", 50, 120);
			expect(vi.getTimerCount()).toBe(0);
			act(() => {
				vi.advanceTimersByTime(500);
			});
			expect(screen.queryByRole("menu")).toBeNull();

			// 轻微抖动（≤8px）仍触发长按菜单
			touchPointer(article, "pointerDown", 50, 100);
			expect(vi.getTimerCount()).toBe(1);
			touchPointer(article, "pointerMove", 53, 104);
			expect(vi.getTimerCount()).toBe(1);
			act(() => {
				vi.advanceTimersByTime(500);
			});
			expect(
				screen.getByRole("button", { name: "消息操作" }).getAttribute("aria-expanded"),
			).toBe("true");
		} finally {
			vi.useRealTimers();
		}

		const menu = await screen.findByRole("menu");
		expect(menu).toBeTruthy();
		expect(await screen.findByRole("toolbar", { name: "常用回应" })).toBeTruthy();
	});

	it("触屏不能选中消息文字；系统菜单先于长按计时触发时直接打开消息菜单", async () => {
		renderBubble(plainMessage());
		const article = screen.getByTestId("chat-message-m_touch");
		expect(article.className).toContain("pointer-coarse:select-none");

		touchPointer(article, "pointerDown", 50, 100);
		expect(fireEvent.contextMenu(article)).toBe(false);
		fireEvent.pointerCancel(article);
		expect(await screen.findByRole("menu")).toBeTruthy();
		// 松手不能再补一次点击关掉菜单，之后的轻点不受影响
		expect(fireEvent.touchEnd(article)).toBe(false);
		expect(fireEvent.touchEnd(article)).toBe(true);
	});

	it("鼠标右键打开消息菜单，选中文字时留给浏览器", async () => {
		renderBubble(plainMessage());
		const article = screen.getByTestId("chat-message-m_touch");
		const selection = vi
			.spyOn(window, "getSelection")
			.mockReturnValue({ toString: () => "测试" } as Selection);
		expect(fireEvent.contextMenu(article)).toBe(true);
		selection.mockRestore();
		expect(fireEvent.contextMenu(article)).toBe(false);
		expect(await screen.findByRole("menu")).toBeTruthy();
	});

	it("别人的消息能选个原因举报，Esc 先退回菜单；自己的不能", async () => {
		const report = vi.fn();
		const actions: MessageActions = {
			forward: vi.fn(),
			pinnedIDs: new Set(),
			canStopAny: false,
			findMessage: () => undefined,
			memberOf: () => undefined,
			openWork: vi.fn(),
			openReader: vi.fn(),
			hold: () => () => {},
			makeRoom: vi.fn(),
			report,
		};
		const bubble = (viewer: string) => (
			<MessageActionsProvider value={actions}>
				<MessageBubble
					animateIn={false}
					conversationKind="room"
					currentUserID={viewer}
					emoteMap={{}}
					highlighted={false}
					message={plainMessage()}
					onImage={() => {}}
					showSender
					showSenderName
				/>
			</MessageActionsProvider>
		);
		const { unmount } = render(bubble("viewer"));
		const open = () => fireEvent.contextMenu(screen.getByTestId("chat-message-m_touch"));
		open();
		fireEvent.click(await screen.findByRole("menuitem", { name: "举报" }));
		fireEvent.keyDown(screen.getByRole("menuitem", { name: "广告或骗钱" }), { key: "Escape" });
		fireEvent.click(screen.getByRole("menuitem", { name: "举报" }));
		fireEvent.click(screen.getByRole("menuitem", { name: "骂人或骚扰" }));
		expect(report.mock.calls[0][0].id).toBe("m_touch");
		expect(report.mock.calls[0][1]).toBe("骂人或骚扰");
		unmount();
		render(bubble(plainMessage().sender.id));
		open();
		await screen.findByRole("menu");
		expect(screen.queryByRole("menuitem", { name: "举报" })).toBeNull();
	});

	it("焦点在消息上时回车开菜单、R 回复、E 停在回应上，Esc 把焦点还给消息", async () => {
		const onReply = vi.fn();
		render(
			<MessageBubble
				animateIn={false}
				conversationKind="direct"
				currentUserID="u_1"
				emoteMap={{}}
				highlighted={false}
				message={plainMessage()}
				onImage={() => {}}
				onReply={onReply}
				showSender
				showSenderName
			/>,
		);
		const article = screen.getByTestId("chat-message-m_touch");
		article.focus();
		fireEvent.keyDown(article, { key: "r" });
		expect(onReply).toHaveBeenCalledOnce();
		fireEvent.keyDown(article, { key: "Enter" });
		expect(document.activeElement).toBe(await screen.findByRole("menuitem", { name: "回复" }));
		fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
		expect(document.activeElement).toBe(article);
		await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
		fireEvent.keyDown(article, { key: "e" });
		const tray = await screen.findByRole("toolbar", { name: "常用回应" });
		expect(tray.contains(document.activeElement)).toBe(true);
	});

	it("触屏左滑超过一段后松手就回复，滑得不够则弹回", () => {
		const onReply = vi.fn();
		render(
			<MessageBubble
				animateIn={false}
				conversationKind="direct"
				currentUserID="u_1"
				emoteMap={{}}
				highlighted={false}
				message={plainMessage()}
				onImage={() => {}}
				onReply={onReply}
				showSender
				showSenderName
			/>,
		);
		const article = screen.getByTestId("chat-message-m_touch");
		for (const [distance, times] of [
			[40, 0],
			[90, 1],
		]) {
			touchPointer(article, "pointerDown", 300, 100);
			touchPointer(article, "pointerMove", 288, 101);
			touchPointer(article, "pointerMove", 288 - distance, 101);
			expect(article.hasAttribute("data-swiping")).toBe(true);
			fireEvent.pointerUp(article);
			expect(article.hasAttribute("data-swiping")).toBe(false);
			expect(onReply).toHaveBeenCalledTimes(times);
		}
	});

	it("触屏长按独立图片也能打开操作菜单且不误触发图片灯箱", async () => {
		const onImage = vi.fn();
		vi.useFakeTimers();
		try {
			renderBubble(imageMessage(undefined), onImage);
			const imgButton = screen.getByRole("button", { name: "查看图片" });
			touchPointer(imgButton, "pointerDown", 60, 120);
			act(() => {
				vi.advanceTimersByTime(500);
			});
			// 长按松手后的合成点击应被吞掉，不打开图片灯箱
			fireEvent.click(imgButton);
			expect(onImage).not.toHaveBeenCalled();
			expect(
				screen.getByRole("button", { name: "消息操作" }).getAttribute("aria-expanded"),
			).toBe("true");
		} finally {
			vi.useRealTimers();
		}
		expect(await screen.findByRole("toolbar", { name: "常用回应" })).toBeTruthy();
	});
});

it("外站发来的语音和本站一样显示，文字点开才出现，带的表情仍是图片", () => {
	const base = "/api/v1/chat/conversations/c_1/messages/m_voice/federated-media/";
	const { container } = renderBubble({
		...imageMessage("晚安![img:emoji-1]"),
		id: "m_voice",
		type: "voice",
		sender: { ...sender, federation_id: "alice@lxq.info" },
		media: [
			{ id: "emoji-1", url: `${base}emoji-1`, mime_type: "image/png", size: 9 },
			{ id: "voice1", url: `${base}voice1`, mime_type: "audio/mpeg", size: 9000 },
		],
	});
	expect(container.querySelector("audio")?.getAttribute("src")).toBe(`${base}voice1`);
	const text = screen.getByText("晚安", { exact: false });
	expect(text.closest("[hidden]")).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "显示语音文字" }));
	expect(text.closest("[hidden]")).toBeNull();
	expect(container.querySelector(`[src="${base}emoji-1"]`)).toBeTruthy();
});

it("又来新消息时气泡不重新挂载，正在播放的语音不会断", () => {
	const props: MessageBubbleProps = {
		animateIn: true,
		conversationKind: "direct",
		currentUserID: "u_1",
		emoteMap: {},
		highlighted: false,
		message: {
			...imageMessage(""),
			id: "m_new",
			type: "voice",
			media: [{ id: "v", url: "/v.wav", mime_type: "audio/wav", size: 64044 }],
		},
		messageRef: () => {},
		onImage: () => {},
		showSender: true,
		showSenderName: true,
	};
	const { container, rerender } = render(<MessageBubble {...props} />);
	const audio = container.querySelector("audio");
	expect(audio).not.toBeNull();
	rerender(<MessageBubble {...props} animateIn={false} />);
	expect(container.querySelector("audio")).toBe(audio);
});

it("机器人发出的跨站卡片渲染为卡片组件而不是纯文本回复气泡", () => {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	client.setQueryData(["chat", "federation", "settings"], { address: "me@xunrua.top" });
	const cardMessage: ChatMessage = {
		...imageMessage("[卡片] 克劳德大小姐想要 1 项权限"),
		id: "m_card",
		type: "text",
		media: undefined,
		sender: { ...sender, id: "u_bot", display_name: "克劳德大小姐", is_bot: true },
		card: {
			bot: "bot@xunrua.top",
			fallback: "[卡片] 克劳德大小姐想要 1 项权限：改聊天室资料。等站长答复",
			people: { "bot@xunrua.top": { name: "克劳德大小姐" } },
			content: {
				version: 1,
				kind: "grant",
				title: "克劳德大小姐想要 1 项权限",
				blocks: [
					{
						type: "checks",
						id: "functions",
						options: [{ id: "room.update", text: "改聊天室资料" }],
						value: ["room.update"],
					},
				],
				actions: [
					{ id: "approve", text: "同意" },
					{ id: "reject", text: "不同意" },
				],
				answerers: { site_admin: "lxq.info" },
				expires_at: "2099-01-01T00:00:00Z",
			},
		},
	};
	const { container } = render(
		<QueryClientProvider client={client}>
			<MessageBubble
				animateIn={false}
				conversationKind="room"
				currentUserID="u_2"
				emoteMap={{}}
				highlighted={false}
				message={cardMessage}
				messageRef={() => {}}
				onImage={() => {}}
				showSender
				showSenderName
			/>
		</QueryClientProvider>,
	);
	expect(container.querySelector("kizuna-card")).not.toBeNull();
	expect(container.querySelector('[data-testid="bot-reply"]')).toBeNull();
	// 卡片自带页脚时间，气泡外不重复渲染时间戳
	expect(container.querySelector("[data-chat-message-meta]")).toBeNull();
});
