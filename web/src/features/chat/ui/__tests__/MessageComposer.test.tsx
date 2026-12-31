import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatDraftProvider } from "../../hooks/use-chat-draft";
import type { ChatMember, ChatMessage, ChatUser } from "../../model/types";
import { MessageComposer, type MessageComposerProps } from "../MessageComposer";
import { MessageEditComposer } from "../MessageEditComposer";

const sendMocks = vi.hoisted(() => ({
	mutateAsync: vi.fn(),
	edit: vi.fn(),
	upload: vi.fn(),
	purposes: [] as string[],
}));

vi.mock("../../api/queries", () => ({
	useSendChatMessage: () => ({ mutateAsync: sendMocks.mutateAsync, isPending: false }),
	useChatMembers: () => ({ data: activeMembers }),
	useChatBotCommands: () => ({ data: undefined, isLoading: false }),
	useChatMessages: () => ({ data: messagePages ? { pages: messagePages } : undefined }),
	useEditChatMessage: () => ({ mutate: sendMocks.edit, isPending: false }),
}));
vi.mock("../../hooks/useChatTyping", () => ({
	useChatTypingBroadcaster: () => ({ notifyTyping: vi.fn(), notifyStopped: vi.fn() }),
}));
const mockEmojiGroups: unknown[] = [];
const mockCustomEmojis: { owned: unknown[]; favorited: unknown[] } = { owned: [], favorited: [] };
vi.mock("@features/emojis/api/queries", () => ({
	useAllEmojis: () => ({ data: mockEmojiGroups, isLoading: false }),
	useEmojiCatalog: () => ({ data: mockEmojiGroups, isLoading: false }),
}));
vi.mock("@features/customemoji/api/queries", () => ({
	useMyCustomEmojis: () => ({ data: mockCustomEmojis, isLoading: false }),
}));
vi.mock("@features/emojis/ui/EmojiPicker", () => ({
	EmojiPicker: ({
		onSelect,
	}: {
		onSelect: (emoji: {
			id: number;
			name: string;
			url: string;
			custom_emoji_id?: string;
			relation?: "owned" | "favorited";
			meta?: { size?: number; type?: number };
		}) => void;
	}) => (
		<div>
			<button
				type="button"
				onClick={() =>
					onSelect({
						id: -1,
						name: "自传猫",
						url: "/uploads/cat.gif",
						custom_emoji_id: "ce_1",
						relation: "owned",
					})
				}
			>
				点自定义表情
			</button>
			<button
				type="button"
				onClick={() =>
					onSelect({
						id: 200,
						name: "[2233娘_喝茶]",
						url: "/uploads/tea.png",
						meta: { size: 2, type: 2 },
					})
				}
			>
				点大表情
			</button>
			<button
				type="button"
				onClick={() =>
					onSelect({
						id: 201,
						name: "[tv_可爱]",
						url: "/uploads/tv.png",
						meta: { size: 1, type: 1 },
					})
				}
			>
				点小表情
			</button>
		</div>
	),
}));
vi.mock("@features/emojis/api/mutations", () => ({
	useUploadEmoji: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@entities/media/hooks/use-chunked-upload", () => ({
	useChunkedUpload: ({ purpose }: { purpose: string }) => ({
		uploadFile: (...args: unknown[]) => {
			sendMocks.purposes.push(purpose);
			return sendMocks.upload(...args);
		},
	}),
}));

const video = vi.hoisted(() => ({
	info: undefined as
		| undefined
		| {
				width: number;
				height: number;
				duration: number;
				audioBitrate: number;
				canCompress: boolean;
		  },
	/** 每次开始准备视频时选的清晰度。 */
	prepared: [] as string[],
}));
vi.mock("../../lib/compress-video", () => ({
	knownVideoInfo: () => video.info,
	readVideoInfo: () => new Promise(() => {}),
	createVideoUpload:
		(
			quality: string,
			upload: (file: File, report: unknown, signal: AbortSignal) => Promise<unknown>,
		) =>
		(file: File, report: unknown, signal: AbortSignal) => {
			video.prepared.push(quality);
			return upload(file, report, signal);
		},
}));

const voice = vi.hoisted(() => ({
	status: "idle",
	start: vi.fn(),
	pause: vi.fn(),
	resume: vi.fn(),
	finish: vi.fn(),
	cancel: vi.fn(),
	onRecorded: undefined as ((file: File) => void) | undefined,
}));
vi.mock("../../hooks/use-voice-recorder", () => ({
	VOICE_LEVEL_MS: 80,
	useVoiceRecorder: (_: string, onRecorded: (file: File) => void) => {
		voice.onRecorded = onRecorded;
		return {
			...voice,
			seconds: 3,
			levels: { current: [0.2, 0.8] },
			previewURL: null,
		};
	},
}));

const selfID = "00000000-0000-0000-0000-000000000001";
const peerID = "00000000-0000-0000-0000-000000000002";
const sender = { id: peerID, username: "bob", display_name: "Bob", avatar_url: "" };

const members: ChatMember[] = [
	{
		user: { id: selfID, username: "alice", display_name: "Alice", avatar_url: "" },
		role: "member",
		joined_at: "2026-08-25T08:00:00Z",
		is_muted: false,
		online: false,
		can_speak: true,
	},
	{
		user: sender,
		role: "member",
		joined_at: "2026-08-25T08:00:00Z",
		is_muted: false,
		online: false,
		can_speak: true,
	},
];
const carol = {
	id: "00000000-0000-0000-0000-000000000003",
	username: "carol",
	display_name: "Carol",
	avatar_url: "",
};
const linjian = {
	id: "00000000-0000-0000-0000-000000000004",
	username: "linjian",
	display_name: "林间",
	avatar_url: "",
};
const roomBot = {
	id: "00000000-0000-0000-0000-000000000005",
	username: "saber",
	display_name: "Saber",
	avatar_url: "",
	is_bot: true,
};
const extraMembers: ChatMember[] = [
	{
		user: carol,
		role: "owner",
		joined_at: "2026-08-26T08:00:00Z",
		is_muted: false,
		online: false,
		can_speak: true,
	},
	{
		user: linjian,
		role: "member",
		joined_at: "2026-08-27T08:00:00Z",
		is_muted: false,
		online: false,
		can_speak: true,
	},
	{
		user: roomBot,
		role: "member",
		joined_at: "2026-08-28T08:00:00Z",
		is_muted: false,
		online: false,
		can_speak: true,
	},
];
let activeMembers = members;
/** 会话面板已缓存的消息页，按分页首屏最新排列；缺省表示还没加载到消息。 */
let messagePages: { data: ChatMessage[] }[] | undefined;
function textMessage(content?: string): ChatMessage {
	return {
		id: "m_ref",
		conversation_id: "c_1",
		sender,
		type: "text",
		content,
		reactions: [],
		is_deleted: false,
		created_at: "2026-08-25T08:00:00Z",
	};
}

function messageFrom(sender: ChatUser, id: string): ChatMessage {
	return { ...textMessage("hi"), id, sender };
}

/** 在 contentEditable 里模拟「打完一段文字、光标停在末尾」的输入。 */
function typeInto(box: HTMLElement, text: string) {
	box.focus();
	box.textContent = text;
	const range = document.createRange();
	range.setStart(box.firstChild as Text, text.length);
	range.collapse(true);
	const selection = window.getSelection();
	selection?.removeAllRanges();
	selection?.addRange(range);
	fireEvent.input(box);
}

const composerElement = (props: Partial<MessageComposerProps> = {}) => (
	<MessageComposer
		conversationID="c_1"
		currentUserID={selfID}
		onCancelReply={() => {}}
		replyTarget={null}
		{...props}
	/>
);
const renderComposer = () => render(composerElement());

function selectAttachment(name: string) {
	fireEvent.keyDown(screen.getByRole("button", { name: "添加附件" }), { key: "ArrowDown" });
	fireEvent.click(screen.getByRole("menuitem", { name }));
}

afterEach(() => {
	cleanup();
	sendMocks.mutateAsync.mockReset();
	sendMocks.edit.mockReset();
	sendMocks.upload.mockReset();
	activeMembers = members;
	messagePages = undefined;
});

it("慢速模式没到时间时写明还要等多久，草稿留着；一次只能发一条", () => {
	const until = Date.now() + 8000;
	const { rerender } = render(composerElement({ slowMode: { until } }));
	const input = screen.getByRole("textbox", { name: "消息内容" });
	expect(input.dataset.placeholder).toMatch(/^慢速模式，[78] 秒后能再发$/);
	typeInto(input, "太快了");
	fireEvent.click(screen.getByRole("button", { name: "发送消息" }));
	expect(sendMocks.mutateAsync).not.toHaveBeenCalled();
	expect(input.textContent).toContain("太快了");
	rerender(composerElement({ slowMode: { until: 0 } }));
	fireEvent.click(screen.getByRole("button", { name: "发送消息" }));
	expect(sendMocks.mutateAsync).toHaveBeenCalledOnce();
});

describe("MessageComposer", () => {
	it("剥离表情占位符，不泄漏裸 token 文本", () => {
		render(
			<MessageComposer
				conversationID="c_1"
				currentUserID={selfID}
				onCancelReply={() => {}}
				replyTarget={textMessage("你好[1:00000000-0000-0000-0000-000000000001]世界")}
			/>,
		);

		expect(screen.getByText("你好世界")).toBeTruthy();
		expect(screen.queryByText(/\[1:/)).toBeNull();
	});

	it("回复预览把提及占位符还原成 @username，不泄漏裸 token", () => {
		render(
			<MessageComposer
				conversationID="c_1"
				currentUserID={selfID}
				onCancelReply={() => {}}
				replyTarget={textMessage(`@(bob:${peerID}) 你好`)}
			/>,
		);

		expect(screen.getByText("@bob 你好")).toBeTruthy();
		expect(screen.queryByText(/@\(bob:/)).toBeNull();
	});

	it("选择回复目标后重新聚焦消息输入框", () => {
		const { rerender } = render(
			<>
				<button type="button">回复</button>
				<MessageComposer
					conversationID="c_1"
					currentUserID={selfID}
					onCancelReply={() => {}}
					replyTarget={null}
				/>
			</>,
		);
		screen.getByRole("button", { name: "回复" }).focus();

		rerender(
			<>
				<button type="button">回复</button>
				<MessageComposer
					conversationID="c_1"
					currentUserID={selfID}
					onCancelReply={() => {}}
					replyTarget={textMessage("原消息")}
				/>
			</>,
		);

		expect(screen.getByRole("textbox")).toBe(document.activeElement);
	});

	it("输入 @ 弹出会话成员候选，自己不在候选里", () => {
		render(
			<MessageComposer
				conversationID="c_1"
				currentUserID={selfID}
				onCancelReply={() => {}}
				replyTarget={null}
			/>,
		);

		typeInto(screen.getByRole("textbox"), "@");

		expect(screen.getByRole("option", { name: /Bob/ })).toBeTruthy();
		expect(screen.queryByRole("option", { name: /Alice/ })).toBeNull();
	});

	it("选中候选后发出的正文是提及占位符，而非用户名字面量", async () => {
		render(
			<MessageComposer
				conversationID="c_1"
				currentUserID={selfID}
				onCancelReply={() => {}}
				replyTarget={null}
			/>,
		);
		const box = screen.getByRole("textbox");
		typeInto(box, "@bo");

		fireEvent.click(screen.getByRole("option", { name: /Bob/ }));

		expect(box.querySelector("[data-mention]")?.textContent).toBe("@Bob");
		fireEvent.click(screen.getByRole("button", { name: "发送消息" }));
		await vi.waitFor(() => expect(sendMocks.mutateAsync).toHaveBeenCalled());
		expect(sendMocks.mutateAsync.mock.calls[0][0].input.content).toBe(`@(bob:${peerID})`);
	});

	it("候选浮层开着时按 Esc 只关浮层，不冒泡取消回复", () => {
		const onCancelReply = vi.fn();
		render(
			<MessageComposer
				conversationID="c_1"
				currentUserID={selfID}
				onCancelReply={onCancelReply}
				replyTarget={textMessage("原消息")}
			/>,
		);
		const box = screen.getByRole("textbox");
		typeInto(box, "@bo");

		fireEvent.keyDown(box, { key: "Escape" });

		expect(screen.queryByRole("option")).toBeNull();
		expect(onCancelReply).not.toHaveBeenCalled();
	});
});

describe("MessageComposer 输入操作", () => {
	it("能发起投票时附件面板才有投票", () => {
		const { rerender } = render(composerElement({ conversationKind: "room" }));
		const open = () =>
			fireEvent.keyDown(screen.getByRole("button", { name: "添加附件" }), {
				key: "ArrowDown",
			});
		open();
		expect(screen.queryByRole("menuitem", { name: "投票" })).toBeNull();
		rerender(composerElement({ conversationKind: "room", canPoll: true }));
		expect(screen.getByRole("menuitem", { name: "投票" })).toBeTruthy();
	});

	it("附件面板的图片和视频共用一个文件选择器", () => {
		render(
			<MessageComposer
				conversationID="c_1"
				conversationKind="room"
				conversationTitle="大厅"
				currentUserID={selfID}
				onCancelReply={() => {}}
				replyTarget={textMessage("被引用的内容")}
			/>,
		);
		const mediaInput = screen.getByLabelText("选择图片或视频");
		const openFilePicker = vi.spyOn(mediaInput, "click");
		selectAttachment("图片和视频");
		expect(openFilePicker).toHaveBeenCalledOnce();
	});

	it("输入 @ 打开真实候选，选择后提交成员占位符并保留原草稿", () => {
		render(
			<MessageComposer
				conversationID="c_1"
				currentUserID={selfID}
				onCancelReply={() => {}}
				replyTarget={null}
			/>,
		);
		const editor = screen.getByRole("textbox");
		typeInto(editor, "请看 @");
		expect(screen.getByRole("option", { name: /Bob/ })).toBeTruthy();
		expect(screen.queryByRole("option", { name: /Alice/ })).toBeNull();
		fireEvent.click(screen.getByRole("option", { name: /Bob/ }));
		fireEvent.click(screen.getByRole("button", { name: "发送消息" }));
		expect(sendMocks.mutateAsync.mock.calls[0][0].input.content).toBe(`请看 @(bob:${peerID})`);
	});
});

describe("MessageComposer 全体提及", () => {
	it.each([
		"@",
		"@全体",
		"@all",
	])("房间输入 %s 可选择全体成员，并发送独立的全体占位符", async (query) => {
		render(
			<MessageComposer
				conversationID="c_1"
				conversationKind="room"
				currentUserID={selfID}
				onCancelReply={() => {}}
				replyTarget={null}
			/>,
		);
		const box = screen.getByRole("textbox");
		typeInto(box, query);
		const all = screen.getByRole("option", { name: /全体成员/ });
		expect(screen.getAllByRole("option")[0]).toBe(all);
		fireEvent.keyDown(box, { key: "Enter" });
		expect(sendMocks.mutateAsync).not.toHaveBeenCalled();
		expect(box.querySelector('[data-mention="all"]')?.textContent).toBe("@所有人");
		fireEvent.click(screen.getByRole("button", { name: "发送消息" }));
		await vi.waitFor(() => expect(sendMocks.mutateAsync).toHaveBeenCalled());
		expect(sendMocks.mutateAsync.mock.calls[0][0].input.content).toBe("@(all:all)");
	});

	it("私聊不提供全体提及候选", () => {
		render(
			<MessageComposer
				conversationID="c_1"
				conversationKind="direct"
				currentUserID={selfID}
				onCancelReply={() => {}}
				replyTarget={null}
			/>,
		);
		typeInto(screen.getByRole("textbox"), "@");
		expect(screen.queryByRole("option", { name: /全体成员/ })).toBeNull();
		expect(screen.getByRole("option", { name: /Bob/ })).toBeTruthy();
	});
});

describe("MessageComposer 提及候选", () => {
	beforeEach(() => {
		activeMembers = [...members, ...extraMembers];
		// 页内按时间升序：Bob 更早，Carol 刚说话
		messagePages = [{ data: [messageFrom(sender, "m1"), messageFrom(carol, "m2")] }];
	});

	it("全体成员置顶带人数，最近发言者排前，角色与机器人带标签", () => {
		render(
			<MessageComposer
				conversationID="c_1"
				conversationKind="room"
				currentUserID={selfID}
				onCancelReply={() => {}}
				replyTarget={null}
			/>,
		);
		typeInto(screen.getByRole("textbox"), "@");

		const options = screen.getAllByRole("option");
		expect(options).toHaveLength(5);
		expect(options[0].textContent).toContain("全体成员");
		expect(options[0].textContent).toContain("5 人");
		expect(options[1].textContent).toContain("Carol");
		expect(options[1].textContent).toContain("管理员");
		expect(options[2].textContent).toContain("Bob");
		expect(options[3].textContent).toContain("林间");
		expect(options[4].textContent).toContain("灵伴");
	});

	it("拼音首字母也能筛到人", () => {
		render(
			<MessageComposer
				conversationID="c_1"
				conversationKind="room"
				currentUserID={selfID}
				onCancelReply={() => {}}
				replyTarget={null}
			/>,
		);
		typeInto(screen.getByRole("textbox"), "@lj");

		expect(screen.getAllByRole("option")).toHaveLength(1);
		expect(screen.getByRole("option", { name: /林间/ })).toBeTruthy();
	});

	it("输入框暴露 aria-autocomplete 与展开态，Esc 只收浮层", () => {
		render(
			<MessageComposer
				conversationID="c_1"
				conversationKind="room"
				currentUserID={selfID}
				onCancelReply={() => {}}
				replyTarget={null}
			/>,
		);
		const box = screen.getByRole("textbox");
		typeInto(box, "@");
		const listbox = screen.getByRole("listbox");
		expect(box.getAttribute("aria-autocomplete")).toBe("list");
		expect(box.getAttribute("aria-controls")).toBe(listbox.id);
		expect(box.getAttribute("aria-activedescendant")).toBe(screen.getAllByRole("option")[0].id);

		fireEvent.keyDown(box, { key: "Escape" });

		expect(screen.queryByRole("listbox")).toBeNull();
		expect(box.getAttribute("aria-expanded")).toBe("false");
	});

	it.each(["Enter", "Tab"])("方向键选择成员后用 %s 插入且不发送", (key) => {
		render(
			<MessageComposer
				conversationID="c_1"
				conversationKind="room"
				currentUserID={selfID}
				onCancelReply={() => {}}
				replyTarget={null}
			/>,
		);
		const box = screen.getByRole("textbox");
		typeInto(box, "请看 @");
		const options = screen.getAllByRole("option");
		fireEvent.keyDown(box, { key: "ArrowDown" });
		expect(box.getAttribute("aria-activedescendant")).toBe(options[1].id);
		fireEvent.keyDown(box, { key: "ArrowUp" });
		expect(box.getAttribute("aria-activedescendant")).toBe(options[0].id);
		fireEvent.keyDown(box, { key: "ArrowDown" });
		fireEvent.keyDown(box, { key });
		expect(box.textContent).toBe("请看 @Carol\u00a0");
		expect(screen.queryByRole("listbox")).toBeNull();
		expect(sendMocks.mutateAsync).not.toHaveBeenCalled();
	});

	it("Esc 保留草稿，邮箱和超过二十字的查询不触发", () => {
		render(
			<MessageComposer
				conversationID="c_1"
				conversationKind="room"
				currentUserID={selfID}
				onCancelReply={() => {}}
				replyTarget={null}
			/>,
		);
		const box = screen.getByRole("textbox");
		typeInto(box, "请看 @lj");
		fireEvent.keyDown(box, { key: "Escape" });
		expect(box.textContent).toBe("请看 @lj");
		typeInto(box, "person@example.com");
		expect(screen.queryByRole("listbox")).toBeNull();
		typeInto(box, `@${"字".repeat(21)}`);
		expect(screen.queryByRole("listbox")).toBeNull();
	});
});

describe("MessageEditComposer 全体提及", () => {
	it("房间编辑可选全体成员，预填的全体提及仍保留在提交正文中", () => {
		render(
			<MessageEditComposer
				message={textMessage("@(all:all) 原文")}
				conversationKind="room"
				currentUserID={selfID}
				onClose={() => {}}
			/>,
		);
		const box = screen.getByRole("textbox");
		expect(box.querySelector('[data-mention="all"]')?.textContent).toBe("@所有人");
		const tail = document.createTextNode(" @");
		box.append(tail);
		const range = document.createRange();
		range.setStart(tail, tail.length);
		range.collapse(true);
		window.getSelection()?.removeAllRanges();
		window.getSelection()?.addRange(range);
		fireEvent.input(box);
		fireEvent.click(screen.getByRole("option", { name: /全体成员/ }));
		fireEvent.click(screen.getByRole("button", { name: "保存编辑" }));
		expect(sendMocks.edit.mock.calls[0][0].input.content).toBe("@(all:all) 原文 @(all:all)");
		expect(sendMocks.mutateAsync).not.toHaveBeenCalled();
	});
});

describe("乐观提交", () => {
	it("网络未完成时立即清空输入框并允许连续提交", () => {
		sendMocks.mutateAsync.mockReturnValue(new Promise(() => {}));
		render(
			<MessageComposer
				conversationID="c_1"
				currentUserID={selfID}
				onCancelReply={() => {}}
				replyTarget={null}
			/>,
		);
		const box = screen.getByRole("textbox");
		typeInto(box, "第一条");
		fireEvent.keyDown(box, { key: "Enter" });
		expect(box.textContent).toBe("");
		typeInto(box, "第二条");
		const button = screen.getByRole("button", { name: "发送消息" });
		expect(button.querySelector(".animate-spin")).toBeNull();
		fireEvent.click(button);
		expect(sendMocks.mutateAsync).toHaveBeenCalledTimes(2);
		expect(sendMocks.mutateAsync.mock.calls.map(([request]) => request.input.content)).toEqual([
			"第一条",
			"第二条",
		]);
	});

	it("提交时快照引用内容并立即解除回复", () => {
		const cancel = vi.fn();
		const target = textMessage("被引用的内容");
		render(
			<MessageComposer
				conversationID="c_1"
				currentUserID={selfID}
				onCancelReply={cancel}
				replyTarget={target}
			/>,
		);
		typeInto(screen.getByRole("textbox"), "回复正文");
		fireEvent.click(screen.getByRole("button", { name: "发送消息" }));
		expect(sendMocks.mutateAsync.mock.calls[0][0]).toMatchObject({
			input: { reply_to_id: target.id },
			draft: { reply_to: { id: target.id, content: target.content, sender } },
		});
		expect(cancel).toHaveBeenCalledOnce();
	});
});

it("图片上传未完成也可发送并移交原始文件", async () => {
	sendMocks.upload.mockReturnValue(new Promise(() => {}));
	const { container } = render(
		<MessageComposer
			conversationID="c_1"
			currentUserID={selfID}
			onCancelReply={() => {}}
			replyTarget={null}
		/>,
	);
	const file = new File(["image"], "photo.png", { type: "image/png" });
	fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
		target: { files: [file] },
	});
	const send = screen.getByRole("button", { name: "发送消息" }) as HTMLButtonElement;
	await vi.waitFor(() => expect(send.disabled).toBe(false));
	fireEvent.click(send);
	expect(sendMocks.mutateAsync).toHaveBeenCalledOnce();
	const request = sendMocks.mutateAsync.mock.calls[0][0];
	expect(request.input.type).toBe("image");
	expect(request.input.content).toBe(`![img:${request.images[0].id}]`);
	expect(request.images[0].task.file).toBe(file);
	expect(screen.getByRole("textbox").textContent).toBe("");
});

it("提及候选在输入壳外呈现，并保留正文、焦点和原光标", () => {
	render(
		<MessageComposer
			conversationID="c_1"
			currentUserID={selfID}
			onCancelReply={() => {}}
			replyTarget={null}
		/>,
	);
	const editor = screen.getByRole("textbox");
	const shell = editor.closest('[data-slot="rich-text-input"]');
	expect(shell).not.toBeNull();
	typeInto(editor, "@bo");
	const list = screen.getByRole("listbox");
	expect(shell?.contains(list)).toBe(false);
	expect(editor.textContent).toBe("@bo");
	expect(document.activeElement).toBe(editor);
	expect(window.getSelection()?.anchorNode).toBe(editor.firstChild);
	expect(window.getSelection()?.anchorOffset).toBe(3);
	fireEvent.keyDown(editor, { key: "Escape" });
	expect(sendMocks.mutateAsync).not.toHaveBeenCalled();
});

it("乐观发送含联邦影子用户提及的消息时在 draft 中携带 mentions 映射", async () => {
	const federatedPeer: ChatUser = {
		id: "a70d9d9a-e558-44a0-aa82-edc6d3cfbbe2",
		username: "remote_a70d9d9ae55844a0aa82edc6",
		display_name: "我为超管",
		avatar_url: "",
		federation_id: "1@lxq.info",
	};
	activeMembers = [
		...members,
		{
			user: federatedPeer,
			role: "member",
			joined_at: "2026-12-11T13:00:00Z",
			is_muted: false,
			online: true,
			can_speak: true,
		},
	];
	render(
		<MessageComposer
			conversationID="c_1"
			conversationKind="room"
			currentUserID={selfID}
			onCancelReply={() => {}}
			replyTarget={null}
		/>,
	);
	const editor = screen.getByRole("textbox");
	typeInto(editor, "@我为");
	fireEvent.click(screen.getByRole("option", { name: /我为超管/ }));
	fireEvent.keyDown(editor, { key: "Enter" });
	await vi.waitFor(() => expect(sendMocks.mutateAsync).toHaveBeenCalledOnce());
	const request = sendMocks.mutateAsync.mock.calls[0][0];
	const token = `@(${federatedPeer.username}:${federatedPeer.id})`;
	expect(request.input.content).toBe(token);
	expect(request.draft.mentions).toEqual({ [token]: federatedPeer });
});

it("纯多图发送支持合并发送与单独发送切换", async () => {
	sendMocks.upload.mockImplementation(() => new Promise(() => {}));
	const firstDone = Promise.resolve();
	const secondDone = Promise.resolve();
	sendMocks.mutateAsync.mockReturnValueOnce(firstDone).mockReturnValueOnce(secondDone);
	const { container } = render(
		<MessageComposer
			conversationID="c_1"
			currentUserID={selfID}
			onCancelReply={() => {}}
			replyTarget={null}
		/>,
	);
	const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
	const fileA = new File(["a"], "a.png", { type: "image/png" });
	const fileB = new File(["b"], "b.png", { type: "image/png" });
	fireEvent.change(fileInput, { target: { files: [fileA, fileB] } });

	expect(await screen.findByText("已选 2 张图片")).toBeTruthy();
	const separateTab = screen.getByRole("radio", { name: "单独发送" });
	fireEvent.click(separateTab);

	fireEvent.click(screen.getByRole("button", { name: "发送消息" }));
	await vi.waitFor(() => expect(sendMocks.mutateAsync).toHaveBeenCalledTimes(2));
	const [firstReq, secondReq] = sendMocks.mutateAsync.mock.calls.map(([req]) => req);
	expect(firstReq.images).toHaveLength(1);
	expect(secondReq.images).toHaveLength(1);
	expect(firstReq.images[0].task.file).toBe(fileA);
	expect(secondReq.images[0].task.file).toBe(fileB);
	expect(firstReq.idempotencyKey).not.toBe(secondReq.idempotencyKey);
	expect(firstReq.after).toBeUndefined();
	expect(secondReq.after).toBeInstanceOf(Promise);
});

it("点击自定义表情与大表情(size=2)立即发送且保留输入框草稿，小表情仅插入输入框", async () => {
	render(
		<MessageComposer
			conversationID="c_1"
			currentUserID={selfID}
			onCancelReply={() => {}}
			replyTarget={null}
		/>,
	);
	const editor = screen.getByRole("textbox");
	typeInto(editor, "未发草稿");

	fireEvent.click(screen.getByRole("button", { name: "点自定义表情" }));
	await vi.waitFor(() => expect(sendMocks.mutateAsync).toHaveBeenCalledTimes(1));
	expect(sendMocks.mutateAsync.mock.calls[0][0].input.content).toBe("[自传猫:ce_1]");
	expect(sendMocks.mutateAsync.mock.calls[0][0].draft.custom_emote).toEqual({
		"[自传猫:ce_1]": expect.objectContaining({ custom_emoji_id: "ce_1", relation: "owned" }),
	});
	expect(editor.textContent).toBe("未发草稿");
	fireEvent.click(screen.getByRole("button", { name: "点大表情" }));
	await vi.waitFor(() => expect(sendMocks.mutateAsync).toHaveBeenCalledTimes(2));
	expect(sendMocks.mutateAsync.mock.calls[1][0].input.content).toBe("[2233娘_喝茶]");
	expect(editor.textContent).toBe("未发草稿");

	fireEvent.click(screen.getByRole("button", { name: "点小表情" }));
	expect(sendMocks.mutateAsync).toHaveBeenCalledTimes(2);
});

const draftFiles = () =>
	within(screen.getByRole("list", { name: "待发送的视频和文件" })).getAllByRole("listitem");
const sendDraft = () => fireEvent.click(screen.getByRole("button", { name: "发送消息" }));

describe("MessageComposer 视频和文件", () => {
	const clip = () => new File(["video"], "demo.mp4", { type: "video/mp4" });
	const photo = () => new File(["image"], "photo.png", { type: "image/png" });
	const report = () => new File(["%PDF-1.7"], "报告.pdf", { type: "application/pdf" });

	beforeEach(() => {
		sendMocks.upload.mockReturnValue(new Promise(() => {}));
	});

	it("视频先放进草稿并开始上传，点发送时带上文字说明", async () => {
		renderComposer();
		const editor = screen.getByRole("textbox");
		typeInto(editor, "一段测试视频");
		const file = clip();
		fireEvent.change(screen.getByLabelText("选择图片或视频"), { target: { files: [file] } });
		expect(draftFiles()).toHaveLength(1);
		expect(sendMocks.mutateAsync).not.toHaveBeenCalled();
		await vi.waitFor(() => expect(sendMocks.upload).toHaveBeenCalledOnce());

		sendDraft();
		const [request] = sendMocks.mutateAsync.mock.calls[0];
		expect(request.input).toEqual({ type: "video", content: "一段测试视频" });
		expect(request.images[0].task.file).toBe(file);
		expect(screen.queryByRole("list", { name: "待发送的视频和文件" })).toBeNull();
		expect(editor.textContent).toBe("");
	});

	it("没有写字也能发送，发完后还能接着发", () => {
		renderComposer();
		const input = screen.getByLabelText("选择文件");
		for (const count of [1, 2]) {
			fireEvent.change(input, { target: { files: [report()] } });
			sendDraft();
			expect(sendMocks.mutateAsync).toHaveBeenCalledTimes(count);
		}
		expect(sendMocks.mutateAsync.mock.calls[1][0].input).toEqual({ type: "file" });
	});

	it("从文件入口选的图片也按原文件发，不支持的类型直接提示", () => {
		renderComposer();
		const input = screen.getByLabelText("选择文件");
		expect(input.getAttribute("accept")).toContain(".pdf");
		expect(input.getAttribute("accept")).not.toContain(".html");
		fireEvent.change(input, { target: { files: [new File(["<p>"], "page.html"), photo()] } });
		expect(draftFiles()).toHaveLength(1);
		expect(sendMocks.purposes.at(-1)).toBe("chat-file");
		sendDraft();
		expect(sendMocks.mutateAsync.mock.calls[0][0].input).toEqual({ type: "file" });
	});

	it("图片、视频和文件一起发时按顺序各发一条，文字跟着图片", async () => {
		renderComposer();
		const editor = screen.getByRole("textbox");
		typeInto(editor, "都在这");
		fireEvent.change(screen.getByLabelText("选择图片或视频"), {
			target: { files: [clip(), photo()] },
		});
		fireEvent.change(screen.getByLabelText("选择文件"), { target: { files: [report()] } });
		await vi.waitFor(() => expect(editor.querySelector("[data-image]")).toBeTruthy());
		sendMocks.mutateAsync.mockResolvedValue(undefined);
		sendDraft();
		const requests = sendMocks.mutateAsync.mock.calls.map(([request]) => request);
		expect(requests.map(({ input }) => input.type)).toEqual(["image", "video", "file"]);
		expect(requests[0].input.content).toContain("都在这");
		expect(requests[1].input.content).toBeUndefined();
		expect(requests.map(({ after }) => Boolean(after))).toEqual([false, true, true]);
	});

	it("可以移除，上传失败时可以重试", async () => {
		sendMocks.upload.mockRejectedValueOnce(new Error("断网"));
		render(<ChatDraftProvider>{composerElement()}</ChatDraftProvider>);
		fireEvent.change(screen.getByLabelText("选择文件"), { target: { files: [report()] } });
		fireEvent.click(await screen.findByRole("button", { name: "重新上传 报告.pdf" }));
		expect(sendMocks.upload).toHaveBeenCalledTimes(2);
		expect(screen.getByRole("progressbar", { name: "正在上传 报告.pdf" })).toBeTruthy();
		const signal: AbortSignal = sendMocks.upload.mock.calls[1][1].signal;
		expect(signal.aborted).toBe(false);
		fireEvent.click(screen.getByRole("button", { name: "移除 报告.pdf" }));
		expect(signal.aborted, "移除后不再占用带宽").toBe(true);
		expect(screen.queryByRole("list", { name: "待发送的视频和文件" })).toBeNull();
		expect(screen.getByRole("button", { name: "录制语音" })).toBeTruthy();
	});

	it("粘贴视频和文件时放进草稿", () => {
		renderComposer();
		fireEvent.paste(screen.getByRole("textbox"), {
			clipboardData: { files: [clip(), report()], getData: () => "" },
		});
		expect(draftFiles()).toHaveLength(2);
	});
});

describe("MessageComposer 拖放", () => {
	const clip = new File(["video"], "demo.mp4", { type: "video/mp4" });
	const drag = (files: File[]) => ({
		dataTransfer: {
			types: ["Files"],
			items: files.map((file) => ({
				kind: "file",
				type: file.type,
				getAsFile: () => file,
				webkitGetAsEntry: () => ({ isDirectory: file.name === "文件夹" }),
			})),
		},
	});

	function renderPanel() {
		const panel = document.createElement("div");
		const outside = document.createElement("div");
		document.body.append(panel, outside);
		render(
			<MessageComposer
				conversationID="c_1"
				currentUserID={selfID}
				dropTarget={panel}
				onCancelReply={() => {}}
				replyTarget={null}
			/>,
			{ container: panel },
		);
		return { panel, outside };
	}

	beforeEach(() => {
		sendMocks.upload.mockReturnValue(new Promise(() => {}));
	});
	afterEach(() => {
		document.body.replaceChildren();
	});

	it("经过时出现落点，松手后放进草稿", () => {
		const { panel } = renderPanel();
		fireEvent.dragOver(panel, drag([clip]));
		expect(screen.getByText("发图片和视频")).toBeTruthy();
		fireEvent.drop(panel, drag([clip]));
		expect(screen.queryByTestId("chat-drop-overlay")).toBeNull();
		expect(draftFiles()).toHaveLength(1);
		sendDraft();
		expect(sendMocks.mutateAsync.mock.calls[0][0].input.type).toBe("video");
	});

	it("落在原文件区域时按文件发送", () => {
		const { panel } = renderPanel();
		fireEvent.dragOver(panel, drag([clip]));
		fireEvent.drop(screen.getByText("发原文件"), drag([clip]));
		sendDraft();
		expect(sendMocks.mutateAsync.mock.calls[0][0].input.type).toBe("file");
	});

	it("落在会话外时不接收，也不让浏览器打开文件", () => {
		const { panel, outside } = renderPanel();
		fireEvent.dragOver(panel, drag([clip]));
		expect(fireEvent.dragOver(outside, drag([clip]))).toBe(false);
		expect(screen.queryByTestId("chat-drop-overlay")).toBeNull();
		expect(fireEvent.drop(outside, drag([clip]))).toBe(false);
		expect(screen.queryByRole("list", { name: "待发送的视频和文件" })).toBeNull();
	});

	it("拖页面里的图片时不出现落点", () => {
		const { panel } = renderPanel();
		fireEvent.dragStart(panel);
		fireEvent.dragOver(panel, drag([clip]));
		expect(screen.queryByTestId("chat-drop-overlay")).toBeNull();
		fireEvent.dragEnd(panel);
		fireEvent.dragOver(panel, drag([clip]));
		expect(screen.getByTestId("chat-drop-overlay")).toBeTruthy();
	});

	it("文件夹给出提示，其余文件照常放进来", () => {
		const { panel } = renderPanel();
		fireEvent.drop(panel, drag([new File([], "文件夹"), clip]));
		expect(draftFiles()).toHaveLength(1);
	});
});

describe("MessageComposer 语音", () => {
	afterEach(() => {
		voice.status = "idle";
		for (const mock of [voice.start, voice.pause, voice.finish, voice.cancel]) mock.mockReset();
	});
	const touch = { pointerId: 1, pointerType: "touch", isPrimary: true, width: 20, height: 20 };
	const mic = () => screen.getByRole("button", { name: "录制语音" });

	it("没有内容时右端是麦克风，写了字就变成发送", () => {
		renderComposer();
		const button = mic();
		typeInto(screen.getByRole("textbox"), "你好");
		expect(screen.getByRole("button", { name: "发送消息" })).toBe(button);
		fireEvent.pointerDown(button, touch);
		expect(voice.start).not.toHaveBeenCalled();
	});

	it("录好的语音以 voice 类型发送，不带走输入草稿", async () => {
		renderComposer();
		const editor = screen.getByRole("textbox");
		typeInto(editor, "没写完");
		const recording = new File(["wav"], "voice.wav", { type: "audio/wav" });
		act(() => voice.onRecorded?.(recording));
		await vi.waitFor(() => expect(sendMocks.mutateAsync).toHaveBeenCalledOnce());
		const req = sendMocks.mutateAsync.mock.calls[0][0];
		expect(req.input).toEqual({ type: "voice" });
		expect(req.images[0].task.file).toBe(recording);
		expect(editor.textContent).toBe("没写完");
	});

	it("鼠标或键盘点一下开始，录音栏提供删除、暂停和发送", () => {
		const { rerender } = renderComposer();
		const button = mic();
		fireEvent.click(button);
		expect(voice.start).toHaveBeenCalledOnce();
		voice.status = "recording";
		rerender(composerElement());
		fireEvent.click(screen.getByRole("button", { name: "暂停录音" }));
		expect(voice.pause).toHaveBeenCalledOnce();
		// 开始和发送是同一个按钮，键盘焦点不丢
		expect(screen.getByRole("button", { name: "发送语音" })).toBe(button);
		fireEvent.click(button);
		expect(voice.finish).toHaveBeenCalledOnce();
		fireEvent.click(screen.getByRole("button", { name: "删除录音" }));
		expect(voice.cancel).toHaveBeenCalledOnce();
		expect(document.activeElement).toBe(button);
	});

	it("Escape 丢弃录音，不影响正在回复的消息", () => {
		voice.status = "recording";
		const cancelReply = vi.fn();
		render(
			<MessageComposer
				conversationID="c_1"
				currentUserID={selfID}
				onCancelReply={cancelReply}
				replyTarget={textMessage("原消息")}
			/>,
		);
		fireEvent.keyDown(screen.getByRole("button", { name: "发送语音" }), { key: "Escape" });
		expect(voice.cancel).toHaveBeenCalledOnce();
		expect(cancelReply).not.toHaveBeenCalled();
	});

	it("触屏按住录音，松开发送，补发的点击不会再录一次", () => {
		const { rerender } = renderComposer();
		const button = mic();
		fireEvent.pointerDown(button, { ...touch, clientX: 300, clientY: 700 });
		expect(voice.start).toHaveBeenCalledOnce();
		voice.status = "recording";
		rerender(composerElement());
		expect(screen.getByText("左滑取消")).toBeTruthy();
		fireEvent.pointerUp(button, { ...touch, clientX: 300, clientY: 700 });
		expect(voice.finish).toHaveBeenCalledOnce();
		voice.status = "idle";
		rerender(composerElement());
		fireEvent.click(button);
		expect(voice.start).toHaveBeenCalledOnce();
	});

	it("左滑到头取消，上滑锁定后松手继续录", () => {
		const { rerender } = renderComposer();
		const button = mic();
		const hold = () => {
			voice.status = "idle";
			rerender(composerElement());
			fireEvent.pointerDown(button, { ...touch, clientX: 300, clientY: 700 });
			voice.status = "recording";
			rerender(composerElement());
		};
		hold();
		fireEvent.pointerMove(button, { ...touch, clientX: 160, clientY: 690 });
		expect(voice.cancel).toHaveBeenCalledOnce();

		hold();
		fireEvent.pointerMove(button, { ...touch, clientX: 295, clientY: 610 });
		fireEvent.pointerUp(button, { ...touch, clientX: 295, clientY: 610 });
		fireEvent.click(button);
		expect(voice.finish).not.toHaveBeenCalled();
		expect(voice.cancel).toHaveBeenCalledOnce();
		expect(screen.getByRole("button", { name: "暂停录音" })).toBeTruthy();
	});

	it("授权弹窗打断按住时取消并提示，不留下没人操作的录音", () => {
		const { rerender } = renderComposer();
		const button = mic();
		fireEvent.pointerDown(button, touch);
		voice.status = "starting";
		rerender(composerElement());
		fireEvent.pointerCancel(button, touch);
		expect(voice.cancel).toHaveBeenCalledOnce();
		expect(voice.finish).not.toHaveBeenCalled();
	});

	it("读屏软件的点按没有接触面积，按点击处理", () => {
		renderComposer();
		fireEvent.pointerDown(mic(), { ...touch, width: 0, height: 0 });
		expect(voice.start).not.toHaveBeenCalled();
		fireEvent.click(mic());
		expect(voice.start).toHaveBeenCalledOnce();
	});
});

describe("MessageComposer 视频清晰度", () => {
	const addVideo = (megabytes: number, duration = 23) => {
		video.info = {
			width: 3840,
			height: 2160,
			duration,
			audioBitrate: 128_000,
			canCompress: true,
		};
		const file = new File(["video"], "demo.mp4", { type: "video/mp4" });
		Object.defineProperty(file, "size", { value: megabytes * 1024 * 1024 });
		fireEvent.change(screen.getByLabelText("选择图片或视频"), { target: { files: [file] } });
	};

	beforeEach(() => {
		video.prepared = [];
		sendMocks.upload.mockReturnValue(new Promise(() => {}));
	});
	afterEach(() => {
		video.info = undefined;
	});

	it("默认 720p，换成原画会重新上传，发完回到 720p", async () => {
		renderComposer();
		addVideo(38);
		await vi.waitFor(() => expect(video.prepared).toEqual(["720p"]));
		screen.getByRole("button", { name: "清晰度 720p" }).focus();
		fireEvent.keyDown(document.activeElement as Element, { key: "Enter" });
		const options = await screen.findAllByRole("menuitemradio");
		expect(options.map((option) => option.textContent)).toEqual([
			"720p约 4 MB",
			"1080p约 8 MB",
			"原画38 MB",
		]);
		expect(options[0].getAttribute("aria-checked")).toBe("true");
		fireEvent.click(options[2]);
		await vi.waitFor(() => expect(video.prepared).toEqual(["720p", "original"]));
		expect(draftFiles()).toHaveLength(1);

		sendDraft();
		addVideo(38);
		expect(screen.getByRole("button", { name: "清晰度 720p" })).toBeTruthy();
	});

	it("超过 50 MB 的视频读完信息之前不发出，附件留着", () => {
		renderComposer();
		addVideo(186);
		video.info = undefined;
		sendDraft();
		expect(draftFiles()).toHaveLength(1);

		fireEvent.click(screen.getByRole("button", { name: "移除 demo.mp4" }));
		addVideo(38);
		video.info = undefined;
		sendDraft();
		expect(screen.queryByRole("button", { name: "移除 demo.mp4" })).toBeNull();
	});

	it("超过 50 MB 的视频也收下，压完还太大时说明原因、不能发送", () => {
		renderComposer();
		addVideo(186);
		expect(screen.getByRole("button", { name: "清晰度 720p" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "移除 demo.mp4" }));

		addVideo(900, 580);
		expect(screen.getByRole("alert").textContent).toMatch(/压完还有约 \d+ MB，最多发 50 MB/);
		const send = screen.getByRole<HTMLButtonElement>("button", { name: "发送消息" });
		expect(send.disabled).toBe(true);
		fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
		expect(sendMocks.mutateAsync).not.toHaveBeenCalled();
	});
});
