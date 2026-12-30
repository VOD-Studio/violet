/**
 * ChatWorkspace 组件测试
 *
 * 验证：
 * 1. 正常渲染侧边栏会话列表和消息区域
 * 2. 输入框使用 RichCommentInput 并提供表情选择、图片选择、发送按钮
 * 3. 消息列表中正确渲染消息内容与气泡
 */
import { formatDate } from "@shared/lib/date";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
	ChatMember,
	ChatMessage,
	ChatMessageReader,
	ChatMessageReference,
} from "../../model/types";

vi.mock("@tanstack/react-router", () => ({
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

const mockMe = {
	id: "u_me",
	username: "xfy",
	display_name: "xfy",
	avatar_url: "",
};
let mockIdentityLoaded = true;

const mockOtherUser = {
	id: "u_other",
	username: "dfy",
	display_name: "dfy",
	avatar_url: "",
};

const mockContact = {
	id: "u_contact",
	username: "alice",
	display_name: "Alice",
	avatar_url: "",
};
const mockSecondContact = {
	id: "u_second_contact",
	username: "bob",
	display_name: "Bob",
	avatar_url: "",
};

const mockCreateMutateAsync = vi.fn().mockResolvedValue({ id: "c_2" });

const mockConversation = {
	id: "c_1",
	kind: "direct" as const,
	title: "",
	owner: mockMe,
	members: [
		{
			user: mockMe,
			role: "owner" as const,
			joined_at: "2026-08-20T08:00:00Z",
			is_muted: false,
			online: false,
			can_speak: true,
		},
		{
			user: mockOtherUser,
			role: "member" as const,
			joined_at: "2026-08-20T08:00:00Z",
			is_muted: false,
			online: false,
			can_speak: true,
		},
	] as ChatMember[],
	unread_count: 0,
	created_at: "2026-08-20T08:00:00Z",
	updated_at: "2026-08-20T08:30:00Z",
	last_message: {
		id: "m_1",
		conversation_id: "c_1",
		sender: mockMe,
		type: "text" as const,
		content: "hello world",
		is_deleted: false,
		reply_to: undefined as ChatMessageReference | undefined,
		reactions: [],
		created_at: "2026-08-20T08:30:00Z",
	},
};
let mockConversations = [mockConversation];

const mockReadMutate = vi.fn();
const mockSendMutateAsync = vi.fn().mockResolvedValue({});
let mockReaders: ChatMessageReader[] = [];

const defaultChatMessagesResult = () => ({
	data: {
		pages: [
			{
				data: [mockConversation.last_message] as ChatMessage[],
				pagination: { has_more: false },
			},
		],
		pageParams: [""],
	},
	isLoading: false,
	hasNextPage: false,
	isFetchingNextPage: false,
	fetchNextPage: vi.fn(),
});
const useChatMessagesMock = vi.fn(defaultChatMessagesResult);

vi.mock("@features/auth/api/queries", () => ({
	useMe: () => ({
		data: mockIdentityLoaded ? mockMe : undefined,
		isLoading: !mockIdentityLoaded,
	}),
}));

vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: () => false,
}));

vi.mock("@features/emojis/api/queries", () => ({
	useAllEmojis: () => ({ data: [], isLoading: false }),
	useEmojiCatalog: () => ({ data: [], isLoading: false }),
}));

const { mockUploadFile } = vi.hoisted(() => ({ mockUploadFile: vi.fn() }));

vi.mock("@entities/media/hooks/use-chunked-upload", () => ({
	useChunkedUpload: () => ({ uploadFile: mockUploadFile }),
}));

vi.mock("@features/chat/hooks/useChatStream", () => ({
	useChatStream: () => {},
}));

vi.mock("@features/chat/hooks/useChatPushNotifications", () => ({
	useChatPushNotifications: () => ({
		enabled: false,
		supported: true,
		permission: "default",
		busy: false,
		enable: vi.fn(),
		disable: vi.fn(),
		updatePreview: vi.fn(),
	}),
}));

vi.mock("@features/chat/api/queries", () => ({
	prefetchChatConversation: vi.fn(),
	useChatConversation: () => ({ data: undefined, isError: false }),
	useChatConversations: () => ({
		data: { data: mockConversations, next_cursor: null },
		isLoading: false,
	}),
	useChatContacts: () => ({
		data: {
			pages: [
				{
					data: [mockContact, mockSecondContact],
					pagination: { has_more: false, limit: 50 },
				},
			],
			pageParams: [""],
		},
		isLoading: false,
		isError: false,
		hasNextPage: false,
		isFetchingNextPage: false,
		fetchNextPage: vi.fn(),
	}),
	useChatMessages: () => useChatMessagesMock(),
	useChatBotCommands: () => ({ data: undefined, isLoading: false }),
	useChatMembers: () => ({
		data: mockConversation.members,
		isLoading: false,
	}),
	useCreateChatConversation: () => ({ mutateAsync: mockCreateMutateAsync }),
	useDeleteChatMessage: () => ({ mutate: vi.fn() }),
	useInviteChatMember: () => ({ mutateAsync: vi.fn() }),
	useLeaveChatConversation: () => ({ mutateAsync: vi.fn() }),
	useMarkChatRead: () => ({ mutate: mockReadMutate }),
	useRemoveChatMember: () => ({ mutate: vi.fn() }),
	useRenameChatConversation: () => ({ mutateAsync: vi.fn() }),
	useSendChatMessage: () => ({
		mutateAsync: mockSendMutateAsync,
		isPending: false,
	}),
	useSetChatMuted: () => ({ mutate: vi.fn() }),
	useSetMemberSilenced: () => ({
		mutate: vi.fn(),
		mutateAsync: vi.fn(),
		isPending: false,
	}),
	useSetMemberRole: () => ({ mutate: vi.fn(), isPending: false }),
	useChatSettings: () => ({ data: { hide_online: false, can_speak: true } }),
	useUpdateChatSettings: () => ({ mutate: vi.fn(), isPending: false }),
	useAddChatMessageReaction: () => ({ mutate: vi.fn(), isPending: false }),
	useRemoveChatMessageReaction: () => ({ mutate: vi.fn(), isPending: false }),
	useChatMessageReaders: () => ({ data: mockReaders, isLoading: false, isError: false }),
}));
vi.mock("../api/queries", () => ({
	prefetchChatConversation: vi.fn(),
	useChatConversation: () => ({ data: undefined, isError: false }),
	useChatConversations: () => ({
		data: { data: mockConversations, next_cursor: null },
		isLoading: false,
	}),
	useChatContacts: () => ({
		data: {
			pages: [
				{
					data: [mockContact, mockSecondContact],
					pagination: { has_more: false, limit: 50 },
				},
			],
			pageParams: [""],
		},
		isLoading: false,
		isError: false,
		hasNextPage: false,
		isFetchingNextPage: false,
		fetchNextPage: vi.fn(),
	}),
	useChatMessages: () => useChatMessagesMock(),
	useChatMembers: () => ({
		data: mockConversation.members,
		isLoading: false,
	}),
	useCreateChatConversation: () => ({ mutateAsync: mockCreateMutateAsync }),
	useDeleteChatMessage: () => ({ mutate: vi.fn() }),
	useInviteChatMember: () => ({ mutateAsync: vi.fn() }),
	useLeaveChatConversation: () => ({ mutateAsync: vi.fn() }),
	useMarkChatRead: () => ({ mutate: mockReadMutate }),
	useRemoveChatMember: () => ({ mutate: vi.fn() }),
	useRenameChatConversation: () => ({ mutateAsync: vi.fn() }),
	useSendChatMessage: () => ({
		mutateAsync: mockSendMutateAsync,
		isPending: false,
	}),
	useSetChatMuted: () => ({ mutate: vi.fn() }),
	useSetMemberSilenced: () => ({
		mutate: vi.fn(),
		mutateAsync: vi.fn(),
		isPending: false,
	}),
	useSetMemberRole: () => ({ mutate: vi.fn(), isPending: false }),
	useChatSettings: () => ({ data: { hide_online: false, can_speak: true } }),
	useUpdateChatSettings: () => ({ mutate: vi.fn(), isPending: false }),
	useAddChatMessageReaction: () => ({ mutate: vi.fn(), isPending: false }),
	useRemoveChatMessageReaction: () => ({ mutate: vi.fn(), isPending: false }),
	useChatMessageReaders: () => ({ data: mockReaders, isLoading: false, isError: false }),
}));

vi.mock("../hooks/useChatStream", () => ({
	useChatStream: () => {},
}));

vi.mock("../hooks/useChatPushNotifications", () => ({
	useChatPushNotifications: () => ({
		enabled: false,
		supported: true,
		permission: "default",
		busy: false,
		enable: vi.fn(),
		disable: vi.fn(),
		updatePreview: vi.fn(),
	}),
}));

vi.mock("../api/queries", () => ({
	prefetchChatConversation: vi.fn(),
	useChatConversation: () => ({ data: undefined, isError: false }),
	useChatConversations: () => ({
		data: { data: mockConversations, next_cursor: null },
		isLoading: false,
	}),
	useChatContacts: () => ({
		data: {
			pages: [
				{
					data: [mockContact, mockSecondContact],
					pagination: { has_more: false, limit: 50 },
				},
			],
			pageParams: [""],
		},
		isLoading: false,
		isError: false,
		hasNextPage: false,
		isFetchingNextPage: false,
		fetchNextPage: vi.fn(),
	}),
	useChatMessages: () => useChatMessagesMock(),
	useChatMembers: () => ({
		data: mockConversation.members,
		isLoading: false,
	}),
	useCreateChatConversation: () => ({ mutateAsync: mockCreateMutateAsync }),
	useDeleteChatMessage: () => ({ mutate: vi.fn() }),
	useInviteChatMember: () => ({ mutateAsync: vi.fn() }),
	useLeaveChatConversation: () => ({ mutateAsync: vi.fn() }),
	useMarkChatRead: () => ({ mutate: mockReadMutate }),
	useRemoveChatMember: () => ({ mutate: vi.fn() }),
	useRenameChatConversation: () => ({ mutateAsync: vi.fn() }),
	useSendChatMessage: () => ({
		mutateAsync: mockSendMutateAsync,
		isPending: false,
	}),
	useSetChatMuted: () => ({ mutate: vi.fn() }),
	useSetMemberSilenced: () => ({
		mutate: vi.fn(),
		mutateAsync: vi.fn(),
		isPending: false,
	}),
	useSetMemberRole: () => ({ mutate: vi.fn(), isPending: false }),
	useChatSettings: () => ({ data: { hide_online: false, can_speak: true } }),
	useUpdateChatSettings: () => ({ mutate: vi.fn(), isPending: false }),
	useAddChatMessageReaction: () => ({ mutate: vi.fn(), isPending: false }),
	useRemoveChatMessageReaction: () => ({ mutate: vi.fn(), isPending: false }),
	useChatMessageReaders: () => ({ data: mockReaders, isLoading: false, isError: false }),
}));

import { ChatWorkspace } from "../ChatWorkspace";
import { ConversationPanel } from "../ConversationPanel";

function createWrapper() {
	const qc = new QueryClient({
		defaultOptions: {
			queries: { retry: false },
			mutations: { retry: false },
		},
	});
	return ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={qc}>{children}</QueryClientProvider>
	);
}

describe("ChatWorkspace", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockIdentityLoaded = true;
		mockUploadFile.mockReset();
		mockConversations = [mockConversation];
		mockCreateMutateAsync.mockImplementation(async () => {
			mockConversations = [...mockConversations, { ...mockConversation, id: "c_2" }];
			return { id: "c_2" };
		});
		window.HTMLElement.prototype.scrollIntoView = vi.fn();
		window.history.replaceState({}, "", "/chat?c=c_1");
		window.HTMLElement.prototype.scrollTo = vi.fn(function (
			this: HTMLElement,
			optionsOrX?: ScrollToOptions | number,
			y?: number,
		) {
			this.scrollTop = typeof optionsOrX === "number" ? (y ?? 0) : (optionsOrX?.top ?? 0);
		}) as typeof window.HTMLElement.prototype.scrollTo;
	});

	afterEach(() => {
		mockReaders = [];
		mockConversation.last_message.reply_to = undefined;
		useChatMessagesMock.mockReturnValue(defaultChatMessagesResult());
		window.history.replaceState({}, "", "/chat");
		cleanup();
	});

	it("只上报前台实际可见的消息，切回窗口和滚动后继续推进", () => {
		let frame: FrameRequestCallback | undefined;
		const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
			frame = callback;
			return 1;
		});
		const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
		const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
		const flushFrame = () =>
			act(() => {
				const callback = frame;
				frame = undefined;
				callback?.(0);
			});
		const latest = {
			...mockConversation.last_message,
			id: "m_2",
			sender: mockOtherUser,
			created_at: "2026-08-20T08:31:00Z",
		};
		useChatMessagesMock.mockReturnValue({
			...defaultChatMessagesResult(),
			data: {
				pages: [
					{
						data: [latest, mockConversation.last_message],
						pagination: { has_more: false },
					},
				],
				pageParams: [""],
			},
		});
		try {
			const panel = (
				<ConversationPanel
					conversation={{ ...mockConversation, unread_count: 0 }}
					currentUserID={mockMe.id}
					onBack={() => {}}
					showDetails={false}
					onToggleDetails={() => {}}
				/>
			);
			const view = render(panel, { wrapper: createWrapper() });
			const list = screen.getByTestId("chat-message-list");
			vi.spyOn(list, "getBoundingClientRect").mockReturnValue({
				top: 0,
				bottom: 300,
				height: 300,
			} as DOMRect);
			vi.spyOn(
				screen.getByTestId("chat-message-m_1"),
				"getBoundingClientRect",
			).mockReturnValue({ top: 200, bottom: 250, height: 50 } as DOMRect);
			const latestBounds = vi
				.spyOn(screen.getByTestId("chat-message-m_2"), "getBoundingClientRect")
				.mockReturnValue({ top: 350, bottom: 400, height: 50 } as DOMRect);
			flushFrame();
			expect(mockReadMutate).not.toHaveBeenCalled();
			visibility.mockReturnValue("visible");
			focus.mockReturnValue(false);
			fireEvent(document, new Event("visibilitychange"));
			flushFrame();
			expect(mockReadMutate).not.toHaveBeenCalled();
			focus.mockReturnValue(true);
			fireEvent(window, new Event("focus"));
			flushFrame();
			expect(mockReadMutate).toHaveBeenLastCalledWith(
				{ id: "c_1", messageId: "m_1" },
				expect.anything(),
			);
			latestBounds.mockReturnValue({ top: 250, bottom: 300, height: 50 } as DOMRect);
			fireEvent.scroll(list);
			flushFrame();
			expect(mockReadMutate).toHaveBeenLastCalledWith(
				{ id: "c_1", messageId: "m_2" },
				expect.anything(),
			);
			fireEvent.scroll(list);
			flushFrame();
			expect(mockReadMutate).toHaveBeenCalledTimes(2);

			Object.defineProperties(list, {
				scrollHeight: { value: 1000, configurable: true },
				clientHeight: { value: 300, configurable: true },
			});
			list.scrollTop = 700;
			fireEvent.scroll(list);
			list.scrollTop = 0;
			fireEvent.scroll(list);
			const third = { ...latest, id: "m_3", created_at: "2026-08-20T08:32:00Z" };
			useChatMessagesMock.mockReturnValue({
				...defaultChatMessagesResult(),
				data: {
					pages: [
						{
							data: [third, latest, mockConversation.last_message],
							pagination: { has_more: false },
						},
					],
					pageParams: [""],
				},
			});
			vi.mocked(window.HTMLElement.prototype.scrollTo).mockClear();
			view.rerender(
				<ConversationPanel
					conversation={{ ...mockConversation, unread_count: 1 }}
					currentUserID={mockMe.id}
					onBack={() => {}}
					showDetails={false}
					onToggleDetails={() => {}}
				/>,
			);
			vi.spyOn(
				screen.getByTestId("chat-message-m_3"),
				"getBoundingClientRect",
			).mockReturnValue({ top: 900, bottom: 950, height: 50 } as DOMRect);
			flushFrame();
			expect(window.HTMLElement.prototype.scrollTo).not.toHaveBeenCalled();
			expect(mockReadMutate).toHaveBeenCalledTimes(2);
			const nextRoomMessage = { ...latest, id: "m_other_room", conversation_id: "c_2" };
			useChatMessagesMock.mockReturnValue({
				...defaultChatMessagesResult(),
				data: {
					pages: [{ data: [nextRoomMessage], pagination: { has_more: false } }],
					pageParams: [""],
				},
			});
			view.rerender(
				<ConversationPanel
					conversation={{ ...mockConversation, id: "c_2" }}
					currentUserID={mockMe.id}
					onBack={() => {}}
					showDetails={false}
					onToggleDetails={() => {}}
				/>,
			);
			vi.spyOn(
				screen.getByTestId("chat-message-list"),
				"getBoundingClientRect",
			).mockReturnValue({ top: 0, bottom: 300, height: 300 } as DOMRect);
			vi.spyOn(
				screen.getByTestId("chat-message-m_other_room"),
				"getBoundingClientRect",
			).mockReturnValue({ top: 200, bottom: 250, height: 50 } as DOMRect);
			flushFrame();
			expect(mockReadMutate).toHaveBeenLastCalledWith(
				{ id: "c_2", messageId: "m_other_room" },
				expect.anything(),
			);
		} finally {
			cleanup();
			raf.mockRestore();
			visibility.mockRestore();
			focus.mockRestore();
		}
	});

	it("贴底子像素误差不阻塞已读提交，且最新消息可见但未读仍大于 0 时自动对账一次", () => {
		let frame: FrameRequestCallback | undefined;
		const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
			frame = callback;
			return 1;
		});
		const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
		const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
		const flushFrame = () =>
			act(() => {
				const callback = frame;
				frame = undefined;
				callback?.(0);
			});
		const latest = {
			...mockConversation.last_message,
			id: "m_latest",
			sender: mockOtherUser,
			created_at: "2026-08-20T08:31:00Z",
		};
		useChatMessagesMock.mockReturnValue({
			...defaultChatMessagesResult(),
			data: {
				pages: [
					{
						data: [latest, mockConversation.last_message],
						pagination: { has_more: false },
					},
				],
				pageParams: [""],
			},
		});
		try {
			const view = render(
				<ConversationPanel
					conversation={{ ...mockConversation, unread_count: 1 }}
					currentUserID={mockMe.id}
					onBack={() => {}}
					showDetails={false}
					onToggleDetails={() => {}}
				/>,
				{ wrapper: createWrapper() },
			);
			const list = screen.getByTestId("chat-message-list");
			vi.spyOn(list, "getBoundingClientRect").mockReturnValue({
				top: 0,
				bottom: 300,
				height: 300,
			} as DOMRect);
			vi.spyOn(
				screen.getByTestId("chat-message-m_1"),
				"getBoundingClientRect",
			).mockReturnValue({ top: 180, bottom: 240, height: 60 } as DOMRect);
			// 模拟高 DPI 下子像素偏移（超出 viewport.bottom 1.5px）
			vi.spyOn(
				screen.getByTestId("chat-message-m_latest"),
				"getBoundingClientRect",
			).mockReturnValue({ top: 245, bottom: 301.5, height: 56.5 } as DOMRect);

			flushFrame();
			expect(mockReadMutate).toHaveBeenCalledTimes(1);
			expect(mockReadMutate).toHaveBeenLastCalledWith(
				{ id: "c_1", messageId: "m_latest" },
				expect.anything(),
			);

			// 模拟旧列表响应竞态：会话仍残留 unread_count=1，触发交互后只补发一次对账，不死循环
			view.rerender(
				<ConversationPanel
					conversation={{ ...mockConversation, unread_count: 1 }}
					currentUserID={mockMe.id}
					onBack={() => {}}
					showDetails={false}
					onToggleDetails={() => {}}
				/>,
			);
			fireEvent.pointerDown(window);
			flushFrame();
			expect(mockReadMutate).toHaveBeenCalledTimes(2);
			fireEvent.pointerDown(window);
			flushFrame();
			expect(mockReadMutate).toHaveBeenCalledTimes(2);
		} finally {
			cleanup();
			raf.mockRestore();
			visibility.mockRestore();
			focus.mockRestore();
		}
	});

	it("长按聊天消息显示消息操作栏", () => {
		vi.useFakeTimers();
		try {
			render(<ChatWorkspace />, { wrapper: createWrapper() });
			fireEvent.pointerDown(screen.getByTestId("chat-message-m_1"), {
				pointerType: "touch",
			});
			vi.advanceTimersByTime(500);
			expect(screen.getByRole("button", { name: "添加回应" })).toBeTruthy();
		} finally {
			vi.useRealTimers();
		}
	});

	it("聊天用户头像链接到对应的公开个人主页", () => {
		render(<ChatWorkspace />, { wrapper: createWrapper() });

		const profileLinks = screen.getAllByRole("link", { name: "dfy 的个人主页" });
		expect(profileLinks[0]?.getAttribute("href")).toBe("/users/dfy");
	});

	function renderRoom() {
		return render(
			<ConversationPanel
				conversation={{ ...mockConversation, kind: "room" }}
				currentUserID={mockMe.id}
				onBack={() => {}}
				showDetails={false}
				onToggleDetails={() => {}}
			/>,
			{ wrapper: createWrapper() },
		);
	}

	it("打开图片与表情预览时不重建来源按钮", () => {
		const result = defaultChatMessagesResult();
		result.data.pages[0].data = [
			{
				...mockConversation.last_message,
				type: "image",
				content: "![img:photo][猫:emoji-1]",
				media: [
					{
						id: "photo",
						url: "/uploads/photo.png",
						thumbnail: "/uploads/photo-thumb.png",
						mime_type: "image/png",
						size: 1,
						width: 1600,
						height: 900,
					},
				],
				custom_emote: {
					"[猫:emoji-1]": {
						url: "/uploads/cat.png",
						custom_emoji_id: "emoji-1",
						relation: "none",
					},
				},
			},
		];
		useChatMessagesMock.mockReturnValue(result);
		renderRoom();
		const photo = screen.getByRole("button", { name: "查看图片" });
		const emoji = screen.getByRole("button", { name: "查看表情 [猫:emoji-1]" });

		fireEvent.click(photo);
		expect(photo.isConnected).toBe(true);
		fireEvent.keyDown(document, { key: "Escape" });
		fireEvent.click(emoji);
		expect(emoji.isConnected).toBe(true);
	});

	it("点击消息发送者名字追加提及，保留草稿并发送用户 ID", async () => {
		useChatMessagesMock.mockReturnValue({
			...defaultChatMessagesResult(),
			data: {
				pages: [
					{
						data: [{ ...mockConversation.last_message, sender: mockOtherUser }],
						pagination: { has_more: false },
					},
				],
				pageParams: [""],
			},
		});
		renderRoom();
		const editor = screen.getByRole("textbox");
		editor.textContent = "请看这里 ";
		fireEvent.input(editor);
		const name = screen.getByRole("button", { name: "提及 dfy" });
		name.focus();
		fireEvent.click(name);
		expect(editor.querySelector("[data-mention]")?.getAttribute("data-mention")).toBe(
			mockOtherUser.id,
		);
		expect(editor.textContent).toBe("请看这里 @dfy\u00a0");
		expect(document.activeElement).toBe(editor);
		fireEvent.click(screen.getByRole("button", { name: "发送消息" }));
		await waitFor(() => expect(mockSendMutateAsync).toHaveBeenCalled());
		expect(mockSendMutateAsync.mock.calls[0][0].input.content).toBe(
			`请看这里 @(dfy:${mockOtherUser.id})`,
		);
	});

	it("点击已读成员名字关闭名单，焦点留在输入框并支持再次点击", async () => {
		mockReaders = [{ user: mockOtherUser, read_at: "2026-09-15T04:52:00Z" }];
		useChatMessagesMock.mockReturnValue({
			...defaultChatMessagesResult(),
			data: {
				pages: [
					{
						data: [
							{
								...mockConversation.last_message,
								read_state: { read_count: 1, member_count: 1 },
							},
						],
						pagination: { has_more: false },
					},
				],
				pageParams: [""],
			},
		});
		renderRoom();
		const editor = screen.getByRole("textbox");
		for (let count = 1; count <= 2; count++) {
			fireEvent.click(screen.getByRole("button", { name: "1 人已读" }));
			fireEvent.click(await screen.findByRole("button", { name: "提及 dfy" }));
			await waitFor(() => {
				expect(screen.queryByRole("button", { name: "提及 dfy" })).toBeNull();
				expect(document.activeElement).toBe(editor);
			});
			expect(editor.querySelectorAll("[data-mention]")).toHaveLength(count);
		}
	});

	it("历史消息中的离开成员不能通过点击名字提及", () => {
		useChatMessagesMock.mockReturnValue({
			...defaultChatMessagesResult(),
			data: {
				pages: [
					{
						data: [{ ...mockConversation.last_message, sender: mockContact }],
						pagination: { has_more: false },
					},
				],
				pageParams: [""],
			},
		});
		renderRoom();
		fireEvent.click(screen.getByRole("button", { name: "提及 Alice" }));
		expect(screen.getByRole("textbox").querySelector("[data-mention]")).toBeNull();
		expect(mockSendMutateAsync).not.toHaveBeenCalled();
	});

	it("输入消息并发送", async () => {
		render(<ChatWorkspace />, { wrapper: createWrapper() });

		const editor = screen.getByRole("textbox", { name: "消息内容" });
		editor.textContent = "新消息测试";
		fireEvent.input(editor);

		const sendBtn = screen.getByRole("button", { name: "发送消息" }) as HTMLButtonElement;
		expect(sendBtn.disabled).toBe(false);
		fireEvent.click(sendBtn);

		expect(mockSendMutateAsync).toHaveBeenCalledWith(
			expect.objectContaining({
				id: "c_1",
				input: {
					type: "text",
					content: "新消息测试",
				},
			}),
		);
	});

	it("选 1 张图 + 文字发送：合并为一条图文消息，而非两条", async () => {
		mockUploadFile.mockResolvedValue({
			file_id: "media-1",
			url: "https://cdn.example.com/media-1.png",
			width: 100,
			height: 80,
		});
		const { container } = render(<ChatWorkspace />, { wrapper: createWrapper() });

		const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
		const file = new File(["binary"], "photo.png", { type: "image/png" });
		fireEvent.change(fileInput, { target: { files: [file] } });

		await waitFor(() => {
			expect(container.querySelector('[data-image-status="done"]')).toBeTruthy();
		});

		const editor = screen.getByRole("textbox", { name: "消息内容" });
		// 用 appendChild 而非 textContent 赋值：后者会清空既有子节点，连带删掉刚插入的图片节点。
		editor.appendChild(document.createTextNode("配图文字"));
		fireEvent.input(editor);
		fireEvent.click(screen.getByRole("button", { name: "发送消息" }));

		await waitFor(() => {
			expect(mockSendMutateAsync).toHaveBeenCalledTimes(1);
		});
		expect(mockSendMutateAsync).toHaveBeenCalledWith(
			expect.objectContaining({
				id: "c_1",
				input: { type: "image", content: "![img:media-1]配图文字" },
				images: [expect.objectContaining({ id: "media-1" })],
			}),
		);
	});

	it("多图 + 文字发送：合并为一条多图消息", async () => {
		mockUploadFile.mockImplementation(async (file: File) =>
			file.name === "a.png"
				? { file_id: "media-a", url: "https://cdn.example.com/a.png", width: 1, height: 1 }
				: { file_id: "media-b", url: "https://cdn.example.com/b.png", width: 1, height: 1 },
		);
		const { container } = render(<ChatWorkspace />, { wrapper: createWrapper() });

		const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
		const fileA = new File(["a"], "a.png", { type: "image/png" });
		const fileB = new File(["b"], "b.png", { type: "image/png" });
		fireEvent.change(fileInput, { target: { files: [fileA, fileB] } });

		await waitFor(() => {
			expect(container.querySelectorAll('[data-image-status="done"]').length).toBe(2);
		});

		const editor = screen.getByRole("textbox", { name: "消息内容" });
		editor.appendChild(document.createTextNode("两张图"));
		fireEvent.input(editor);
		fireEvent.click(screen.getByRole("button", { name: "发送消息" }));

		await waitFor(() => {
			expect(mockSendMutateAsync).toHaveBeenCalledTimes(1);
		});
		expect(mockSendMutateAsync).toHaveBeenCalledWith(
			expect.objectContaining({
				id: "c_1",
				input: {
					type: "image",
					content: "![img:media-a]![img:media-b]两张图",
				},
			}),
		);
	});

	it("选择消息回复并在发送请求中携带引用", async () => {
		render(<ChatWorkspace />, { wrapper: createWrapper() });

		fireEvent.keyDown(screen.getByRole("button", { name: "消息操作" }), { key: "Enter" });
		fireEvent.click(await screen.findByRole("menuitem", { name: "回复消息" }));
		await screen.findByRole("button", { name: "取消回复" });
		fireEvent.input(screen.getByRole("textbox", { name: "消息内容" }), {
			target: { textContent: "这是回复" },
		});
		fireEvent.click(screen.getByRole("button", { name: "发送消息" }));

		await waitFor(() => {
			expect(mockSendMutateAsync).toHaveBeenCalledWith(
				expect.objectContaining({
					input: { type: "text", content: "这是回复", reply_to_id: "m_1" },
				}),
			);
		});
	});

	it("展示引用预览并定位到原消息", async () => {
		mockConversation.last_message.reply_to = {
			id: "m_1",
			sender: mockOtherUser,
			type: "text",
			content: "被引用的内容",
			is_deleted: false,
		};
		render(<ChatWorkspace />, { wrapper: createWrapper() });

		expect(screen.getByText("被引用的内容")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "跳转到dfy的引用消息" }));

		await waitFor(() => {
			expect(screen.getByTestId("chat-message-m_1").className).toContain("ring-2");
		});
	});

	it("发送消息后只滚动消息列表，不滚动外层聊天布局", async () => {
		render(<ChatWorkspace />, { wrapper: createWrapper() });

		const messageScroller = screen.getByTestId("chat-message-list") as HTMLDivElement;
		Object.defineProperties(messageScroller, {
			clientHeight: { configurable: true, value: 300 },
			scrollHeight: { configurable: true, value: 1000 },
		});

		const editor = screen.getByRole("textbox", { name: "消息内容" });
		editor.textContent = "滚动目标测试";
		fireEvent.input(editor);
		fireEvent.click(screen.getByRole("button", { name: "发送消息" }));

		await waitFor(() => {
			expect(messageScroller.scrollTop).toBe(700);
		});
		expect(window.HTMLElement.prototype.scrollIntoView).not.toHaveBeenCalled();
	});

	it("流式内容增长时跟随底部，手动上滚暂停并在滚回底部后恢复", () => {
		const observers: Array<{ callback: ResizeObserverCallback; targets: Element[] }> = [];
		class ResizeObserverProbe {
			targets: Element[] = [];
			constructor(readonly callback: ResizeObserverCallback) {
				observers.push(this);
			}
			observe(target: Element) {
				this.targets.push(target);
			}
			unobserve() {}
			disconnect() {}
		}
		vi.stubGlobal("ResizeObserver", ResizeObserverProbe);
		const frames = new Map<number, FrameRequestCallback>();
		let nextFrame = 0;
		const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
			const id = ++nextFrame;
			frames.set(id, callback);
			return id;
		});
		const cancelRaf = vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
			frames.delete(id);
		});
		const botMessage: ChatMessage = {
			...mockConversation.last_message,
			id: "m_bot",
			sender: { ...mockOtherUser, is_bot: true },
			created_at: "2026-08-20T08:31:00Z",
			bot_reply: {
				status: "streaming",
				thinking: "分析中",
				revision: 1,
				updated_at: new Date().toISOString(),
			},
		};
		const setContent = (content: string) =>
			useChatMessagesMock.mockReturnValue({
				...defaultChatMessagesResult(),
				data: {
					pages: [
						{
							data: [{ ...botMessage, content }, mockConversation.last_message],
							pagination: { has_more: false },
						},
					],
					pageParams: [""],
				},
			});
		const panel = () => (
			<ConversationPanel
				conversation={mockConversation}
				currentUserID={mockMe.id}
				onBack={() => {}}
				showDetails={false}
				onToggleDetails={() => {}}
			/>
		);
		try {
			setContent("第一段");
			const view = render(panel(), { wrapper: createWrapper() });
			const list = screen.getByTestId("chat-message-list") as HTMLDivElement;
			let height = 1000;
			let viewportHeight = 300;
			Object.defineProperties(list, {
				clientHeight: { configurable: true, get: () => viewportHeight },
				scrollHeight: { configurable: true, get: () => height },
			});
			const flushResize = (target = list.firstElementChild as Element) => {
				// 同一元素可能被多个 ResizeObserver 实例 observe，
				// 真实浏览器会逐实例回调，这里同样全部触发。
				const matched = observers.filter(({ targets }) => targets.includes(target));
				for (const observer of matched) {
					act(() => observer.callback([], observer as unknown as ResizeObserver));
				}
				act(() => {
					const pending = [...frames.values()];
					frames.clear();
					for (const frame of pending) frame(0);
				});
			};
			list.scrollTop = 700;
			fireEvent.scroll(list);
			height = 1200;
			fireEvent.scroll(list);
			flushResize();
			expect(list.scrollTop).toBe(900);
			fireEvent.scroll(list);

			height = 1300;
			setContent("第一段第二段");
			view.rerender(panel());
			expect(list.scrollTop).toBe(1000);
			fireEvent.scroll(list);

			list.scrollTop = 500;
			fireEvent.scroll(list);
			height = 1400;
			setContent("第一段第二段第三段");
			view.rerender(panel());
			fireEvent.scroll(list);
			flushResize();
			expect(list.scrollTop).toBe(500);

			list.scrollTop = 1100;
			fireEvent.scroll(list);
			height = 1500;
			setContent("第一段第二段第三段第四段");
			view.rerender(panel());
			fireEvent.scroll(list);
			flushResize();
			expect(list.scrollTop).toBe(1200);
			fireEvent.scroll(list);
			viewportHeight = 200;
			flushResize(list);
			expect(list.scrollTop).toBe(1300);
			list.scrollTop = 500;
			fireEvent.scroll(list);
			viewportHeight = 150;
			flushResize(list);
			expect(list.scrollTop).toBe(500);
			viewportHeight = 300;
			list.scrollTop = 1200;
			fireEvent.scroll(list);

			fireEvent.wheel(list, { deltaY: -120 });
			height = 1600;
			setContent("第一段第二段第三段第四段第五段");
			view.rerender(panel());
			fireEvent.scroll(list);
			flushResize();
			expect(list.scrollTop).toBe(1200);
		} finally {
			cleanup();
			raf.mockRestore();
			cancelRaf.mockRestore();
			vi.unstubAllGlobals();
		}
	});

	it("从统一搜索结果发起私聊", () => {
		render(<ChatWorkspace />, { wrapper: createWrapper() });

		fireEvent.change(screen.getByRole("searchbox", { name: "搜索会话、用户或群聊" }), {
			target: { value: "alice" },
		});

		expect(screen.getByText("Alice")).toBeTruthy();
		const profileLink = screen.getByRole("link", { name: "Alice 的个人主页" });
		expect(profileLink.getAttribute("href")).toBe("/users/alice");
		fireEvent.click(screen.getByRole("button", { name: "发起与Alice的私聊" }));

		expect(mockCreateMutateAsync).toHaveBeenCalledWith({
			kind: "direct",
			participant_ids: ["u_contact"],
		});
	});

	it("从新建对话中选择多个成员创建群聊", async () => {
		render(<ChatWorkspace />, { wrapper: createWrapper() });

		fireEvent.click(screen.getByRole("button", { name: "新建会话" }));
		fireEvent.change(screen.getByRole("searchbox", { name: "搜索成员" }), {
			target: { value: "a" },
		});
		fireEvent.click(screen.getByRole("button", { name: "选择 Alice" }));
		fireEvent.click(screen.getByRole("button", { name: "选择 Bob" }));
		fireEvent.click(screen.getByRole("button", { name: "创建群聊" }));

		await waitFor(() => {
			expect(mockCreateMutateAsync).toHaveBeenCalledWith({
				kind: "room",
				participant_ids: ["u_contact", "u_second_contact"],
			});
			expect(new URL(window.location.href).searchParams.get("c")).toBe("c_2");
		});
	});

	it("切换会话时同步 URL 并支持返回列表", () => {
		render(<ChatWorkspace />, { wrapper: createWrapper() });

		expect(new URL(window.location.href).searchParams.get("c")).toBe("c_1");
		fireEvent.click(screen.getByRole("button", { name: "返回会话列表" }));

		expect(new URL(window.location.href).searchParams.has("c")).toBe(false);
	});

	it("身份确定前不开放输入，身份到达后才建立草稿", () => {
		mockIdentityLoaded = false;
		const view = render(<ChatWorkspace />, { wrapper: createWrapper() });
		expect(screen.queryByRole("textbox", { name: "消息内容" })).toBeNull();

		mockIdentityLoaded = true;
		view.rerender(<ChatWorkspace />);
		const editor = screen.getByRole("textbox", { name: "消息内容" });
		editor.textContent = "确定身份后的草稿";
		fireEvent.input(editor);
		view.rerender(<ChatWorkspace />);
		expect(screen.getByRole("textbox", { name: "消息内容" }).textContent).toBe(
			"确定身份后的草稿",
		);
	});

	it("返回列表再进入会话仍保留未发送正文与引用", async () => {
		render(<ChatWorkspace />, { wrapper: createWrapper() });
		fireEvent.keyDown(screen.getByRole("button", { name: "消息操作" }), { key: "Enter" });
		fireEvent.click(await screen.findByRole("menuitem", { name: "回复消息" }));
		await screen.findByRole("button", { name: "取消回复" });
		const editor = screen.getByRole("textbox", { name: "消息内容" });
		editor.textContent = "尚未发送的草稿";
		fireEvent.input(editor);
		fireEvent.click(screen.getByRole("button", { name: "返回会话列表" }));
		fireEvent.click(screen.getByRole("button", { name: "dfy，有未发出的草稿" }));

		expect(screen.getByRole("textbox", { name: "消息内容" }).textContent).toBe(
			"尚未发送的草稿",
		);
		expect(screen.getByRole("button", { name: "取消回复" })).toBeTruthy();
	});

	it("图片上传期间返回列表，完成后恢复的草稿仍能发送原图", async () => {
		const upload = Promise.withResolvers<{
			file_id: string;
			url: string;
			width: number;
			height: number;
		}>();
		mockUploadFile.mockReturnValue(upload.promise);
		const { container } = render(<ChatWorkspace />, { wrapper: createWrapper() });
		const input = container.querySelector('input[type="file"]');
		if (!input) throw new Error("未找到图片上传入口");
		fireEvent.change(input, {
			target: { files: [new File(["image"], "draft.png", { type: "image/png" })] },
		});
		fireEvent.click(screen.getByRole("button", { name: "返回会话列表" }));
		await act(async () => {
			upload.resolve({
				file_id: "draft-image",
				url: "https://cdn.example.com/draft.png",
				width: 40,
				height: 30,
			});
		});
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: "dfy，有未发出的草稿" }));
		});
		await waitFor(() => {
			const image = screen
				.getByRole("textbox", { name: "消息内容" })
				.querySelector('img[data-image="draft-image"]');
			expect(image?.getAttribute("src")).toBe("https://cdn.example.com/draft.png");
		});
		fireEvent.click(screen.getByRole("button", { name: "发送消息" }));
		expect(mockSendMutateAsync).toHaveBeenLastCalledWith(
			expect.objectContaining({
				input: { type: "image", content: "![img:draft-image]" },
			}),
		);
	});

	it("还有更早消息可加载时保留哨兵和加载提示", () => {
		useChatMessagesMock.mockReturnValue({
			...defaultChatMessagesResult(),
			hasNextPage: true,
			isFetchingNextPage: true,
		});
		render(<ChatWorkspace />, { wrapper: createWrapper() });

		expect(screen.getByTestId("chat-load-older-sentinel")).toBeTruthy();
		expect(screen.getByText("加载更早的消息…")).toBeTruthy();
	});

	it("历史读完后按消息日期显示分隔，不把建群日期当作消息日期", () => {
		useChatMessagesMock.mockReturnValue({
			...defaultChatMessagesResult(),
			data: {
				pages: [
					{
						data: [
							{
								...mockConversation.last_message,
								created_at: "2026-09-15T12:30:00Z",
							},
						],
						pagination: { has_more: false },
					},
				],
				pageParams: [""],
			},
		});
		render(<ChatWorkspace />, { wrapper: createWrapper() });

		expect(screen.getByText(formatDate("2026-09-15T12:30:00Z", "long-month-day"))).toBeTruthy();
		expect(
			screen.queryByText(formatDate(mockConversation.created_at, "long-month-day")),
		).toBeNull();
		expect(screen.queryByTestId("chat-load-older-sentinel")).toBeNull();
	});

	it("当前成员被禁言时锁定输入框并展示禁言原因与期限", () => {
		const original = mockConversation.members[0];
		mockConversation.members[0] = {
			...original,
			can_speak: false,
			silenced_until: new Date(Date.now() + 3600_000).toISOString(),
			silenced_reason: "请勿刷屏",
		};
		try {
			render(
				<ConversationPanel
					conversation={mockConversation}
					currentUserID={mockMe.id}
					onBack={vi.fn()}
					showDetails={false}
					onToggleDetails={vi.fn()}
				/>,
				{ wrapper: createWrapper() },
			);
			const banner = screen.getByRole("status");
			expect(banner.textContent).toContain("你已被禁言，暂时无法发言");
			expect(banner.textContent).toContain("请勿刷屏");
			expect(screen.queryByRole("textbox")).toBeNull();
		} finally {
			mockConversation.members[0] = original;
		}
	});
});
