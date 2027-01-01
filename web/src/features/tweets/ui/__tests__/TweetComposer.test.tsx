import type { Emoji } from "@entities/emoji/model/types";
import type { Tweet } from "@entities/tweet/model/types";
import { ApiError } from "@shared/api/error";
import {
	act,
	cleanup,
	createEvent,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExternalTweetPreview } from "../../hooks/useExternalTweetPreview";

// mock useMe
vi.mock("@features/auth/api/queries", () => ({
	useMe: () => ({
		data: { id: "u-1", username: "alice", avatar_url: "/avatar.png" },
	}),
}));

// mock useCreateTweet
const mutateMock = vi.fn();
vi.mock("@features/tweets/api/mutations", () => ({
	useCreateTweet: () => ({
		mutate: mutateMock,
		isPending: false,
	}),
}));

const uploadFileMock = vi.fn();
const previewPostMock = vi.fn();
vi.mock("@shared/api/request", () => ({
	apiPost: (...args: unknown[]) => previewPostMock(...args),
}));
vi.mock("@entities/media/hooks/use-chunked-upload", () => ({
	useChunkedUpload: () => ({ uploadFile: uploadFileMock }),
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

// mock EmojiPicker: 简化受控触发 onSelect
let emojiPickerOnSelect: ((emoji: Emoji) => void) | null = null;
vi.mock("@features/emojis/ui/EmojiPicker", () => ({
	EmojiPicker: ({
		onSelect,
		trigger,
	}: {
		onSelect: (emoji: Emoji) => void;
		trigger?: React.ReactNode;
	}) => {
		emojiPickerOnSelect = onSelect;
		return (
			<div data-testid="emoji-picker-mock">
				{trigger}
				<button
					type="button"
					data-testid="mock-select-emoji"
					onClick={() =>
						onSelect({
							id: 1,
							name: "doge",
							url: "https://emoji/doge.png",
							sort_order: 0,
						})
					}
				>
					Select Doge
				</button>
			</div>
		);
	},
}));

import TweetComposer from "../TweetComposer";

function previewFixture(): ExternalTweetPreview {
	return {
		external_tweet: {
			id: "source",
			source_id: "20",
			canonical_url: "https://x.com/jack/status/20",
			snapshot_version: "v1",
			availability: "available",
			snapshot: {
				author: {
					id: "12",
					name: "Jack",
					handle: "jack",
					url: "https://x.com/jack",
					avatar_url: "",
				},
				text: "原文",
				segments: null,
				published_at: "2020-01-01T00:00:00Z",
				completeness: "complete",
				media: null,
				warnings: null,
			},
		},
		preview_token: "a".repeat(64),
		expires_at: new Date(Date.now() + 900000).toISOString(),
		can_publish: true,
		warnings: [],
	};
}

async function openExternalPreview() {
	fireEvent.click(screen.getByRole("button", { name: "添加链接" }));
	fireEvent.click(screen.getByRole("button", { name: "转发 X 推文" }));
	fireEvent.change(screen.getByRole("textbox", { name: "X 推文链接" }), {
		target: { value: "https://x.com/jack/status/20" },
	});
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "预览原文" }));
	});
}

describe("TweetComposer", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		previewPostMock.mockReset();
		uploadFileMock.mockReset().mockResolvedValue({ url: "/pasted.png" });
		vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:preview");
		vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
		emojiPickerOnSelect = null;
	});
	afterEach(() => {
		cleanup();
		vi.useRealTimers();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("离开发布区后用快捷入口续写，关闭弹窗后草稿仍在原发布器", async () => {
		let scrollPastComposer: (() => void) | undefined;
		vi.stubGlobal(
			"IntersectionObserver",
			class {
				constructor(
					notify: (
						entries: {
							boundingClientRect: { bottom: number };
							rootBounds: { top: number };
						}[],
					) => void,
				) {
					scrollPastComposer = () =>
						notify([{ boundingClientRect: { bottom: -20 }, rootBounds: { top: 96 } }]);
				}
				observe() {}
				disconnect() {}
			},
		);
		render(<TweetComposer quickAccess />);
		fireEvent.change(screen.getByRole("textbox", { name: "推文正文" }), {
			target: { value: "这段话还没写完" },
		});
		expect(screen.queryByRole("button", { name: "写推文" })).toBeNull();
		act(() => scrollPastComposer?.());
		fireEvent.click(screen.getByRole("button", { name: "写推文" }));
		const dialog = await screen.findByRole("dialog", { name: "写推文" });
		const editor = within(dialog).getByRole<HTMLTextAreaElement>("textbox", {
			name: "推文正文",
		});
		expect(editor.value).toBe("这段话还没写完");
		fireEvent.change(editor, { target: { value: "我在原地写完了" } });
		fireEvent.click(within(dialog).getByRole("button", { name: "关闭" }));
		await waitFor(() => expect(screen.queryByRole("dialog", { name: "写推文" })).toBeNull());
		expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "推文正文" }).value).toBe(
			"我在原地写完了",
		);
	});

	it("平时不写字数，快满、写长了和超出时才说出来，超出后不能发", () => {
		render(<TweetComposer />);
		const input = screen.getByPlaceholderText("这会儿在想什么");
		const write = (weight: number) =>
			fireEvent.change(input, { target: { value: "a".repeat(weight) } });
		const publish = screen.getByRole("button", { name: "发出去" });

		write(10);
		expect(screen.getByText(/^还剩/).className).toBe("sr-only");
		write(270);
		expect(screen.getByText("还剩 10").className).toBe("");
		write(281);
		expect(screen.getByText("长推文，281 / 25000")).toBeTruthy();
		expect(publish.hasAttribute("disabled")).toBe(false);
		write(25_003);
		expect(screen.getByText("多了 3")).toBeTruthy();
		expect(publish.hasAttribute("disabled")).toBe(true);
	});

	it("选择表情后在输入框插入 [name] 占位符", () => {
		render(<TweetComposer />);
		const textarea = screen.getByPlaceholderText("这会儿在想什么") as HTMLTextAreaElement;
		fireEvent.change(textarea, { target: { value: "今天天气真好 " } });

		const selectBtn = screen.getByTestId("mock-select-emoji");
		fireEvent.click(selectBtn);

		expect(textarea.value).toBe("今天天气真好 [doge]");
	});

	it("选择纯文字表情插入 text_content", () => {
		render(<TweetComposer />);
		const textarea = screen.getByPlaceholderText("这会儿在想什么") as HTMLTextAreaElement;

		// 直接调用捕获的 onSelect（在 act 中触发以刷新 state）
		act(() => {
			emojiPickerOnSelect?.({
				id: 2,
				name: "kaomoji",
				url: "",
				text_content: "(^_^)",
				sort_order: 0,
			});
		});

		expect(textarea.value).toBe("(^_^)");
	});
	it("选择自定义表情插入 [name:uuid] 占位符", () => {
		render(<TweetComposer />);
		const textarea = screen.getByPlaceholderText("这会儿在想什么") as HTMLTextAreaElement;

		act(() => {
			emojiPickerOnSelect?.({
				id: -1,
				name: "mycat",
				url: "https://emoji/mycat.png",
				custom_emoji_id: "00000000-0000-0000-0000-000000000001",
				relation: "owned",
			});
		});

		expect(textarea.value).toBe("[mycat:00000000-0000-0000-0000-000000000001]");
	});
	it("粘贴图片后上传并随推文提交，上传期间不可发布", async () => {
		let finishUpload!: (result: { url: string }) => void;
		uploadFileMock.mockReturnValueOnce(
			new Promise((resolve) => {
				finishUpload = resolve;
			}),
		);
		render(<TweetComposer />);
		const textarea = screen.getByRole("textbox");
		fireEvent.change(textarea, { target: { value: "配图" } });
		const file = new File(["png"], "clipboard.png", { type: "image/png" });
		const event = createEvent.paste(textarea, {
			clipboardData: { files: [file], getData: () => "" },
		});
		fireEvent(textarea, event);
		expect(event.defaultPrevented).toBe(true);
		expect(uploadFileMock).toHaveBeenCalledWith(file, { onProgress: expect.any(Function) });
		expect(screen.getByLabelText("移除图片")).toBeTruthy();
		expect((screen.getByRole("button", { name: "发出去" }) as HTMLButtonElement).disabled).toBe(
			true,
		);
		await act(async () => finishUpload({ url: "/pasted.png" }));
		fireEvent.click(screen.getByRole("button", { name: "发出去" }));
		expect(mutateMock).toHaveBeenCalledWith(
			{ content: "配图", images: ["/pasted.png"], quote_of: undefined },
			expect.any(Object),
		);
	});

	it.each([
		{ files: [] },
		{ files: [new File(["text"], "note.txt", { type: "text/plain" })] },
	])("无图片的剪贴板保留原生粘贴行为（%j）", ({ files }) => {
		render(<TweetComposer />);
		const textarea = screen.getByRole("textbox");
		const event = createEvent.paste(textarea, {
			clipboardData: { files, getData: () => "粘贴文字" },
		});
		fireEvent(textarea, event);
		expect(event.defaultPrevented).toBe(false);
		expect(uploadFileMock).not.toHaveBeenCalled();
	});

	it("图文混合粘贴上传图片并保留原生文本插入", async () => {
		render(<TweetComposer />);
		const event = createEvent.paste(screen.getByRole("textbox"), {
			clipboardData: {
				files: [new File(["png"], "clipboard.png", { type: "image/png" })],
				getData: () => "图片说明",
			},
		});
		await act(async () => {
			fireEvent(screen.getByRole("textbox"), event);
		});
		expect(event.defaultPrevented).toBe(false);
		expect(uploadFileMock).toHaveBeenCalledTimes(1);
	});

	it("上传期间重复粘贴不会突破四张限制，移除后可以继续添加", async () => {
		let finishUpload!: (result: { url: string }) => void;
		uploadFileMock.mockReturnValueOnce(
			new Promise((resolve) => {
				finishUpload = resolve;
			}),
		);
		render(<TweetComposer />);
		const textarea = screen.getByRole("textbox");
		const file = new File(["png"], "clipboard.png", { type: "image/png" });
		const paste = (files: File[]) =>
			fireEvent.paste(textarea, {
				clipboardData: { files, getData: () => "" },
			});
		paste(Array.from({ length: 5 }, () => file));
		paste([file]);
		expect(uploadFileMock).toHaveBeenCalledTimes(1);
		expect(toast.error).toHaveBeenCalledWith("请等待当前图片上传完成");
		await act(async () => finishUpload({ url: "/pasted.png" }));
		expect(uploadFileMock).toHaveBeenCalledTimes(4);
		expect(screen.getAllByLabelText("移除图片")).toHaveLength(4);
		paste([file]);
		expect(uploadFileMock).toHaveBeenCalledTimes(4);
		expect(toast.error).toHaveBeenCalledWith("最多 4 张图");
		fireEvent.click(screen.getAllByLabelText("移除图片")[0]);
		await act(async () => {
			paste([file]);
		});
		expect(uploadFileMock).toHaveBeenCalledTimes(5);
	});

	it("粘贴超大图片沿用大小限制，上传失败后仍可再次粘贴", async () => {
		render(<TweetComposer />);
		const file = new File(["png"], "large.png", { type: "image/png" });
		Object.defineProperty(file, "size", { value: 10 * 1024 * 1024 + 1 });
		const paste = (image: File) =>
			fireEvent.paste(screen.getByRole("textbox"), {
				clipboardData: { files: [image], getData: () => "" },
			});
		paste(file);
		expect(uploadFileMock).not.toHaveBeenCalled();
		expect(toast.error).toHaveBeenCalledWith("large.png 超过 10MB");
		uploadFileMock.mockRejectedValueOnce(new Error("offline"));
		const valid = new File(["png"], "valid.png", { type: "image/png" });
		paste(valid);
		await waitFor(() => expect(screen.getByText("上传失败")).toBeTruthy());
		await act(async () => {
			paste(valid);
		});
		expect(uploadFileMock).toHaveBeenCalledTimes(2);
	});

	it("预览失败可以关闭链接浮层，正文仍可继续编辑", async () => {
		previewPostMock.mockRejectedValueOnce(
			new ApiError({ error: "EXTERNAL_MEDIA_FAILED", message: "图片准备失败", status: 400 }),
		);
		render(<TweetComposer />);
		const textarea = screen.getByPlaceholderText("这会儿在想什么") as HTMLTextAreaElement;
		fireEvent.change(textarea, { target: { value: "保留我的感想" } });
		await openExternalPreview();
		expect(screen.getByRole("alert").textContent).toContain("图片准备失败");
		expect(
			(screen.getByRole("textbox", { name: "推文正文" }) as HTMLTextAreaElement).value,
		).toBe("保留我的感想");
		expect((screen.getByRole("button", { name: "发出去" }) as HTMLButtonElement).disabled).toBe(
			true,
		);
		fireEvent.keyDown(screen.getByRole("textbox", { name: "X 推文链接" }), {
			key: "Escape",
		});
		await waitFor(() =>
			expect(screen.queryByRole("textbox", { name: "X 推文链接" })).toBeNull(),
		);
		fireEvent.change(textarea, { target: { value: "继续编辑感想" } });
		fireEvent.click(screen.getByRole("button", { name: "发出去" }));
		expect(mutateMock.mock.calls[0][0]).toEqual({
			content: "继续编辑感想",
			images: [],
			quote_of: undefined,
		});
	});

	it("纯转发只提交凭证，重复点击和网络重试沿用同一请求 ID", async () => {
		vi.useFakeTimers();
		previewPostMock.mockResolvedValue({
			...previewFixture(),
			expires_at: new Date(Date.now() + 1000).toISOString(),
		});
		render(<TweetComposer />);
		await openExternalPreview();
		const submit = screen.getByRole("button", { name: "发出去" });
		fireEvent.click(submit);
		fireEvent.click(submit);
		expect(mutateMock).toHaveBeenCalledTimes(1);
		const first = mutateMock.mock.calls[0][0];
		expect(first).toEqual({
			content: "",
			images: [],
			quote_of: undefined,
			external_preview_token: "a".repeat(64),
			client_request_id: expect.any(String),
		});
		act(() => mutateMock.mock.calls[0][1].onError(ApiError.network()));
		act(() => vi.advanceTimersByTime(1100));
		fireEvent.click(submit);
		expect(mutateMock).toHaveBeenCalledTimes(2);
		expect(mutateMock.mock.calls[1][0].client_request_id).toBe(first.client_request_id);
	});

	it("发布时原文变化要求重新预览，感想和链接保留", async () => {
		previewPostMock.mockResolvedValue(previewFixture());
		render(<TweetComposer />);
		const textarea = screen.getByPlaceholderText("这会儿在想什么") as HTMLTextAreaElement;
		fireEvent.change(textarea, { target: { value: "感想草稿" } });
		await openExternalPreview();
		fireEvent.click(screen.getByRole("button", { name: "发出去" }));
		act(() =>
			mutateMock.mock.calls[0][1].onError(
				new ApiError({
					error: "EXTERNAL_PREVIEW_CHANGED",
					message: "请重新预览",
					status: 400,
				}),
			),
		);
		expect(screen.getByRole("alert").textContent).toBe("请重新预览");
		expect(
			(screen.getByRole("textbox", { name: "X 推文链接" }) as HTMLInputElement).value,
		).toBe("https://x.com/jack/status/20");
		expect((screen.getByRole("button", { name: "发出去" }) as HTMLButtonElement).disabled).toBe(
			true,
		);
		await act(async () => fireEvent.click(screen.getByRole("button", { name: "预览原文" })));
		expect(
			(screen.getByRole("textbox", { name: "推文正文" }) as HTMLTextAreaElement).value,
		).toBe("感想草稿");
	});

	it("添加与移除原文保留正文和已上传媒体，普通发布不夹带旧 X 凭证", async () => {
		previewPostMock.mockResolvedValue(previewFixture());
		render(<TweetComposer />);
		const textarea = screen.getByRole("textbox", { name: "推文正文" });
		fireEvent.change(textarea, { target: { value: "我的草稿" } });
		await act(async () =>
			fireEvent.paste(textarea, {
				clipboardData: {
					files: [new File(["png"], "photo.png", { type: "image/png" })],
					getData: () => "",
				},
			}),
		);
		await openExternalPreview();
		fireEvent.click(screen.getByRole("button", { name: "取消 X 转发" }));
		expect(
			(screen.getByRole("textbox", { name: "推文正文" }) as HTMLTextAreaElement).value,
		).toBe("我的草稿");
		expect(screen.getByRole("button", { name: "移除图片" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "添加链接" }));
		fireEvent.click(screen.getByRole("button", { name: "转发 X 推文" }));
		expect((screen.getByRole("button", { name: "发出去" }) as HTMLButtonElement).disabled).toBe(
			true,
		);
		fireEvent.click(screen.getByRole("button", { name: "取消 X 转发" }));
		fireEvent.click(screen.getByRole("button", { name: "发出去" }));
		expect(mutateMock.mock.calls[0][0]).toEqual({
			content: "我的草稿",
			images: ["/pasted.png"],
			quote_of: undefined,
		});
	});

	it("Ctrl/Cmd+Enter 仅从正文提交，X 链接输入只获取预览", async () => {
		previewPostMock.mockResolvedValue(previewFixture());
		render(<TweetComposer />);
		fireEvent.change(screen.getByRole("textbox", { name: "推文正文" }), {
			target: { value: "快捷发布" },
		});
		fireEvent.keyDown(screen.getByRole("textbox", { name: "推文正文" }), {
			key: "Enter",
			metaKey: true,
		});
		expect(mutateMock).toHaveBeenCalledTimes(1);
		act(() => mutateMock.mock.calls[0][1].onError(ApiError.network()));
		mutateMock.mockClear();
		fireEvent.click(screen.getByRole("button", { name: "添加链接" }));
		fireEvent.click(screen.getByRole("button", { name: "转发 X 推文" }));
		const input = screen.getByRole("textbox", { name: "X 推文链接" });
		fireEvent.change(input, { target: { value: "https://x.com/jack/status/20" } });
		await act(async () => fireEvent.keyDown(input, { key: "Enter", ctrlKey: true }));
		expect(previewPostMock).toHaveBeenCalledTimes(1);
		expect(mutateMock).not.toHaveBeenCalled();
	});

	it("用链接和话题入口替换选中的正文，非法话题不会写入草稿", async () => {
		render(<TweetComposer />);
		const textarea = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "推文正文" });
		fireEvent.change(textarea, { target: { value: "开头占位结尾" } });
		textarea.setSelectionRange(2, 4);

		fireEvent.click(screen.getByRole("button", { name: "添加话题" }));
		const topic = screen.getByRole("textbox", { name: "话题名" });
		fireEvent.change(topic, { target: { value: "坏#话题" } });
		fireEvent.keyDown(topic, { key: "Enter" });
		expect(textarea.value).toBe("开头占位结尾");
		expect(screen.getByRole("alert").textContent).toContain("不含 #");

		fireEvent.change(topic, { target: { value: "街角摄影" } });
		fireEvent.keyDown(topic, { key: "Enter" });
		expect(textarea.value).toBe("开头 #街角摄影# 结尾");
		await waitFor(() => expect(document.activeElement).toBe(textarea));
		textarea.setSelectionRange(textarea.value.length, textarea.value.length);

		fireEvent.click(screen.getByRole("button", { name: "添加链接" }));
		const url = screen.getByRole("textbox", { name: "网页链接" });
		fireEvent.change(url, { target: { value: "https://example.org/gallery" } });
		fireEvent.keyDown(url, { key: "Enter" });
		expect(textarea.value).toBe("开头 #街角摄影# 结尾 https://example.org/gallery");
		expect(mutateMock).not.toHaveBeenCalled();
	});

	it("新预览已过期时禁止首次发布", async () => {
		previewPostMock.mockResolvedValue({
			...previewFixture(),
			expires_at: new Date(Date.now() - 1000).toISOString(),
		});
		render(<TweetComposer />);
		await openExternalPreview();
		expect((screen.getByRole("button", { name: "发出去" }) as HTMLButtonElement).disabled).toBe(
			true,
		);
		fireEvent.click(screen.getByRole("button", { name: "发出去" }));
		expect(mutateMock).not.toHaveBeenCalled();
	});

	it("本站引用预览保留取消与发布能力，二级引用不展开", () => {
		const quotedTweet: Tweet = {
			id: "quoted-target",
			author: { id: "u-quoted", username: "quoted", avatar_url: "" },
			content: "被引用的正文",
			images: [
				{ url: "/uploads/first.webp", width: 640, height: 480 },
				{ url: "/uploads/second.webp", width: 640, height: 480 },
			],
			quote_of: "deleted-nested",
			like_count: 0,
			view_count: 0,
			is_liked: false,
			comment_count: 0,
			quote_count: 0,
			created_at: "2026-11-01T00:00:00Z",
			link_cards: [],
		};
		const onCancelQuote = vi.fn();
		const { container, rerender } = render(
			<TweetComposer quotedTweet={quotedTweet} onCancelQuote={onCancelQuote} />,
		);
		expect(screen.queryByRole("link")).toBeNull();
		expect(container.querySelectorAll(".v-quote-card__image")).toHaveLength(1);
		expect(container.querySelector(".v-quote-card__nested")).not.toBeNull();
		fireEvent.change(screen.getByRole("textbox", { name: "推文正文" }), {
			target: { value: "保留草稿" },
		});
		fireEvent.click(screen.getByRole("button", { name: "取消引用" }));
		expect(onCancelQuote).toHaveBeenCalledOnce();
		expect(mutateMock).not.toHaveBeenCalled();
		rerender(<TweetComposer />);
		expect(container.querySelector("[data-slot='quote-card']")).toBeNull();
		expect(screen.getByRole("textbox", { name: "推文正文" })).toHaveProperty(
			"value",
			"保留草稿",
		);

		rerender(<TweetComposer quotedTweet={quotedTweet} onCancelQuote={onCancelQuote} />);
		fireEvent.click(screen.getByRole("button", { name: "发出去" }));
		expect(mutateMock).toHaveBeenCalledWith(
			{ content: "保留草稿", images: [], quote_of: "quoted-target" },
			expect.any(Object),
		);
	});
});
