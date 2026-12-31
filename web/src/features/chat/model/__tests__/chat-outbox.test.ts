import { useSessionStore } from "@shared/api/session";
import type { PagedResponse } from "@shared/api/types";
import { createImageUploadTask, type UploadedImage } from "@shared/lib/image-upload-task";
import { type InfiniteData, QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sendChatMessage } from "../../api/client";
import { chatKeys } from "../../api/keys";
import {
	type ChatSendRequest,
	cancelChatMessage,
	clearChatOutbox,
	enqueueChatMessage,
	reconcileChatOutbox,
	retryChatMessage,
	useChatOutbox,
} from "../chat-outbox";
import { withSentPreviews } from "../sent-previews";
import type { ChatMessage } from "../types";

vi.mock("../../api/client", () => ({ sendChatMessage: vi.fn() }));
const sender = { id: "self", username: "alice", display_name: "Alice", avatar_url: "" };
let qc: QueryClient;
function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<T>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
}
function request(key = "k", content = "hello"): ChatSendRequest {
	return { id: "c1", input: { type: "text", content }, idempotencyKey: key, draft: { sender } };
}
function response(key = "k"): ChatMessage {
	return {
		id: `server-${key}`,
		client_message_id: key,
		conversation_id: "c1",
		sender,
		type: "text",
		content: "hello",
		reactions: [],
		is_deleted: false,
		created_at: "2026-09-16T01:00:00Z",
	};
}
function imageResult(id: string): UploadedImage {
	return { id, url: `/${id}.png`, width: 10, height: 10, size: 5 };
}
beforeEach(() => {
	qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	qc.setQueryData(chatKeys.messages("c1"), {
		pages: [{ data: [], pagination: { limit: 50 } }],
		pageParams: [""],
	});
	useSessionStore.getState().markSessionActive();
	vi.mocked(sendChatMessage).mockReset();
});
afterEach(() => {
	clearChatOutbox();
	qc.clear();
	vi.restoreAllMocks();
});

it("连续发送相同文字独立进入列表，响应逆序也不串消息", async () => {
	const first = deferred<ChatMessage>(),
		second = deferred<ChatMessage>();
	vi.mocked(sendChatMessage)
		.mockReturnValueOnce(first.promise)
		.mockReturnValueOnce(second.promise);
	const one = enqueueChatMessage(qc, request("one"));
	const two = enqueueChatMessage(qc, request("two"));
	expect(useChatOutbox.getState().entries.map((item) => item.status)).toEqual([
		"sending",
		"sending",
	]);
	second.resolve(response("two"));
	await two;
	expect(
		useChatOutbox
			.getState()
			.entries.filter((item) => item.status !== "sent")
			.map((item) => item.request.idempotencyKey),
	).toEqual(["one"]);
	first.resolve(response("one"));
	await one;
	reconcileChatOutbox([response("one"), response("two")]);
	expect(useChatOutbox.getState().entries).toHaveLength(0);
});

it("发完按时间放进列表，不重新取整个会话", async () => {
	const key = chatKeys.messages("c1");
	const refetch = vi.spyOn(qc, "invalidateQueries");
	const later = { ...response("peer"), created_at: "2026-09-16T01:00:01Z" };
	const earlier = { ...response("old"), created_at: "2026-09-16T00:00:00Z" };
	qc.setQueryData(key, {
		pages: [{ data: [later, earlier], pagination: { limit: 50 } }],
		pageParams: [""],
	});
	vi.mocked(sendChatMessage).mockResolvedValue(response());
	await enqueueChatMessage(qc, request());
	const cached = qc.getQueryData<InfiniteData<PagedResponse<ChatMessage>>>(key);
	expect(cached?.pages[0].data.map((message) => message.id)).toEqual([
		"server-peer",
		"server-k",
		"server-old",
	]);
	expect(refetch).not.toHaveBeenCalledWith({ queryKey: key });
});

it("失败保留消息，重复点击重试仍复用幂等键且只发一次", async () => {
	vi.mocked(sendChatMessage).mockRejectedValueOnce(new Error("offline"));
	await enqueueChatMessage(qc, request());
	expect(useChatOutbox.getState().entries[0]).toMatchObject({
		status: "failed",
		error: "消息发送未确认：网络连接异常，请检查连接后重试",
		message: { content: "hello" },
	});
	const retry = deferred<ChatMessage>();
	vi.mocked(sendChatMessage).mockReturnValueOnce(retry.promise);
	const running = retryChatMessage(qc, "k");
	await retryChatMessage(qc, "k");
	expect(sendChatMessage).toHaveBeenCalledTimes(2);
	expect(vi.mocked(sendChatMessage).mock.calls.map((args) => args[2])).toEqual(["k", "k"]);
	retry.resolve(response());
	await running;
	reconcileChatOutbox([response()]);
	expect(useChatOutbox.getState().entries).toHaveLength(0);
});

it("图片先显示本地预览，原任务继续上传并替换正文中的媒体 ID", async () => {
	const upload = deferred<UploadedImage>();
	let report!: (percent: number) => void;
	const task = createImageUploadTask(
		new File(["image"], "photo.png", { type: "image/png" }),
		(_file, progress) => {
			report = progress;
			return upload.promise;
		},
	);
	const releaseInput = task.retain();
	const inInput = task.upload();
	const revoke = vi.spyOn(URL, "revokeObjectURL");
	vi.mocked(sendChatMessage).mockResolvedValue(response());
	const sent = enqueueChatMessage(qc, {
		...request(),
		input: { type: "image", content: "前![img:local]后" },
		images: [{ id: "local", task }],
	});
	releaseInput();
	expect(revoke).not.toHaveBeenCalled();
	expect(useChatOutbox.getState().entries[0]).toMatchObject({
		status: "uploading",
		message: { media: [{ url: task.previewURL }] },
	});
	expect(sendChatMessage).not.toHaveBeenCalled();
	report(50);
	expect(useChatOutbox.getState().entries[0].progress).toBe(50);
	upload.resolve(imageResult("media"));
	await inInput;
	await sent;
	reconcileChatOutbox([response()]);
	expect(sendChatMessage).toHaveBeenCalledWith(
		"c1",
		{ type: "image", content: "前![img:media]后", media_ids: ["media"] },
		"k",
	);
	// 服务器上的那条继续显示本机的图片，不重新下载，直到退出登录
	const confirmed: ChatMessage = {
		...response(),
		type: "image",
		media: [{ id: "media", url: "/media.png", mime_type: "image/webp", size: 5 }],
	};
	expect(revoke).not.toHaveBeenCalled();
	expect(withSentPreviews(confirmed).media?.[0]).toMatchObject({
		url: "/media.png",
		thumbnail: task.previewURL,
	});
	clearChatOutbox();
	expect(revoke).toHaveBeenCalledWith(task.previewURL);
	expect(withSentPreviews(confirmed)).toBe(confirmed);
});

it("以文件发送的图片发出后不保留预览", async () => {
	const file = new File(["image"], "photo.png", { type: "image/png" });
	const task = createImageUploadTask(file, () => Promise.resolve(imageResult("doc")));
	const revoke = vi.spyOn(URL, "revokeObjectURL");
	vi.mocked(sendChatMessage).mockResolvedValue(response());
	await enqueueChatMessage(qc, {
		...request(),
		input: { type: "file" },
		images: [{ id: "local", task }],
	});
	reconcileChatOutbox([response()]);
	expect(revoke).toHaveBeenCalledWith(task.previewURL);
});

it("多图部分失败仅重传失败图片，消息提交失败不重新上传", async () => {
	const uploadA = vi.fn().mockResolvedValue(imageResult("a"));
	const uploadB = vi
		.fn()
		.mockRejectedValueOnce(new Error("offline"))
		.mockResolvedValue(imageResult("b"));
	const a = createImageUploadTask(new File(["a"], "a.png"), uploadA);
	const b = createImageUploadTask(new File(["b"], "b.png"), uploadB);
	await enqueueChatMessage(qc, {
		...request(),
		input: { type: "image", content: "![img:a]![img:b]" },
		images: [
			{ id: "a", task: a },
			{ id: "b", task: b },
		],
	});
	expect(sendChatMessage).not.toHaveBeenCalled();
	expect(useChatOutbox.getState().entries[0].status).toBe("failed");
	vi.mocked(sendChatMessage).mockRejectedValueOnce(new Error("timeout"));
	await retryChatMessage(qc, "k");
	vi.mocked(sendChatMessage).mockResolvedValue(response());
	await retryChatMessage(qc, "k");
	expect(uploadA).toHaveBeenCalledTimes(1);
	expect(uploadB).toHaveBeenCalledTimes(2);
	expect(sendChatMessage).toHaveBeenCalledTimes(2);
});

it("SSE 列表先确认消息，迟到的 HTTP 错误不会将它改为失败", async () => {
	const http = deferred<ChatMessage>();
	vi.mocked(sendChatMessage).mockReturnValue(http.promise);
	const sending = enqueueChatMessage(qc, request());
	reconcileChatOutbox([{ ...response(), conversation_id: "other" }]);
	expect(useChatOutbox.getState().entries).toHaveLength(1);
	reconcileChatOutbox([response()]);
	expect(useChatOutbox.getState().entries).toHaveLength(0);
	http.reject(new Error("timeout"));
	await sending;
	expect(useChatOutbox.getState().entries).toHaveLength(0);
});

it("退出登录释放附件，旧上传完成后不向新会话发送消息", async () => {
	const upload = deferred<UploadedImage>();
	const task = createImageUploadTask(new File(["image"], "image.png"), () => upload.promise);
	const revoke = vi.spyOn(URL, "revokeObjectURL");
	const sending = enqueueChatMessage(qc, {
		...request(),
		input: { type: "image" },
		images: [{ id: "local", task }],
	});
	useSessionStore.getState().clearSessionActive();
	useSessionStore.getState().markSessionActive();
	expect(useChatOutbox.getState().entries).toHaveLength(0);
	expect(revoke).toHaveBeenCalledWith(task.previewURL);
	upload.resolve(imageResult("media"));
	await sending;
	expect(sendChatMessage).not.toHaveBeenCalled();
});

it("离开未加载消息的会话后仍能保留发送成功结果", async () => {
	qc.removeQueries({ queryKey: chatKeys.messages("c1") });
	vi.mocked(sendChatMessage).mockResolvedValue(response());
	await enqueueChatMessage(qc, request());
	expect(useChatOutbox.getState().entries[0]).toMatchObject({
		status: "sent",
		message: { id: "server-k" },
	});
	reconcileChatOutbox([response()]);
	expect(useChatOutbox.getState().entries).toHaveLength(0);
});

it("携带 after 的多图单独发送并行上传且按序提交消息，前置失败不阻塞后续", async () => {
	const uploadA = deferred<UploadedImage>();
	const uploadB = deferred<UploadedImage>();
	const uploadC = deferred<UploadedImage>();
	const taskA = createImageUploadTask(new File(["a"], "a.png"), () => uploadA.promise);
	const taskB = createImageUploadTask(new File(["b"], "b.png"), () => uploadB.promise);
	const taskC = createImageUploadTask(new File(["c"], "c.png"), () => uploadC.promise);
	const sentOrder: string[] = [];
	vi.mocked(sendChatMessage).mockImplementation(async (_id, input, key) => {
		sentOrder.push(key);
		return { ...response(key), content: input.content };
	});

	const first = enqueueChatMessage(qc, {
		...request("img-1"),
		input: { type: "image", content: "![img:a]" },
		images: [{ id: "a", task: taskA }],
	});
	const second = enqueueChatMessage(qc, {
		...request("img-2"),
		input: { type: "image", content: "![img:b]" },
		images: [{ id: "b", task: taskB }],
		after: first,
	});
	const third = enqueueChatMessage(qc, {
		...request("img-3"),
		input: { type: "image", content: "![img:c]" },
		images: [{ id: "c", task: taskC }],
		after: second,
	});

	// 第二张图比第一张图先上传完，但不应抢先调用发送接口
	uploadB.resolve(imageResult("m-b"));
	await Promise.resolve();
	await Promise.resolve();
	expect(sentOrder).toEqual([]);

	// 第一张图上传完成并发送后，第二张图紧随其后按序发送
	uploadA.resolve(imageResult("m-a"));
	await second;
	expect(sentOrder).toEqual(["img-1", "img-2"]);

	uploadC.resolve(imageResult("m-c"));
	await third;
	expect(sentOrder).toEqual(["img-1", "img-2", "img-3"]);

	// 验证前序失败不会阻塞后续图片发送
	const failUpload = deferred<UploadedImage>();
	const okUpload = deferred<UploadedImage>();
	const failedFirst = enqueueChatMessage(qc, {
		...request("img-fail"),
		input: { type: "image", content: "![img:fail]" },
		images: [
			{
				id: "fail",
				task: createImageUploadTask(new File(["f"], "f.png"), () => failUpload.promise),
			},
		],
	});
	const afterFail = enqueueChatMessage(qc, {
		...request("img-after-fail"),
		input: { type: "image", content: "![img:ok]" },
		images: [
			{
				id: "ok",
				task: createImageUploadTask(new File(["o"], "o.png"), () => okUpload.promise),
			},
		],
		after: failedFirst,
	});
	okUpload.resolve(imageResult("m-ok"));
	failUpload.reject(new Error("upload failed"));
	await afterFail;
	expect(sentOrder).toEqual(["img-1", "img-2", "img-3", "img-after-fail"]);
});

it("取消还在上传的视频会中断上传并拿掉气泡，后面的消息照常发出", async () => {
	let aborted = false;
	const task = createImageUploadTask(
		new File(["v"], "a.mp4", { type: "video/mp4" }),
		(_, report, signal) => {
			report(20, { kind: "compress", percent: 40 });
			return new Promise((_resolve, reject) => {
				signal.addEventListener("abort", () => {
					aborted = true;
					reject(new DOMException("上传已取消", "AbortError"));
				});
			});
		},
	);
	const video = enqueueChatMessage(qc, {
		...request("video"),
		input: { type: "video" },
		images: [{ id: "local", task }],
	});
	vi.mocked(sendChatMessage).mockResolvedValue(response("text"));
	const text = enqueueChatMessage(qc, { ...request("text"), after: video });
	expect(useChatOutbox.getState().entries[0]).toMatchObject({
		progress: 20,
		step: { kind: "compress", percent: 40 },
	});

	cancelChatMessage("video");
	await Promise.all([video, text]);
	expect(aborted).toBe(true);
	expect(sendChatMessage).toHaveBeenCalledOnce();
	expect(vi.mocked(sendChatMessage).mock.calls[0][2]).toBe("text");
	expect(useChatOutbox.getState().entries.map(({ request }) => request.idempotencyKey)).toEqual([
		"text",
	]);
});
