import { useSessionStore } from "@shared/api/session";
import type { ImageUploadReference, UploadStep } from "@shared/lib/image-upload-task";
import type { QueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { sendChatMessage } from "../api/client";
import { chatKeys } from "../api/keys";
import { knownVideoInfo, readVideoInfo, sentVideo } from "../lib/compress-video";
import { MEDIA_LABELS, messageDeliveryError } from "../lib/message-delivery-error";
import { sendExtraQualities, stopExtraQualities } from "./extra-qualities";
import { hasMessage, placeMessage } from "./message-cache";
import { clearSentPreviews, keepSentPreview } from "./sent-previews";
import type { ChatMessage, SendMessageInput } from "./types";

export interface ChatSendRequest {
	id: string;
	input: SendMessageInput;
	idempotencyKey: string;
	draft: Pick<
		ChatMessage,
		"sender" | "reply_to" | "shared_tweet" | "music_share" | "custom_emote" | "mentions"
	>;
	images?: ImageUploadReference[];
	/** 若存在，则等待前置消息发送流程落定后再提交消息，用于多图单独发送保序。 */
	after?: Promise<unknown>;
}

export interface OutgoingMessage {
	message: ChatMessage;
	request: ChatSendRequest;
	status: "uploading" | "sending" | "failed" | "sent";
	progress: number;
	/** 视频先压缩再上传，现在做到哪一步。 */
	step?: UploadStep;
	error?: string;
	release: () => void;
}

export const useChatOutbox = create<{ entries: OutgoingMessage[] }>(() => ({ entries: [] }));

function remove(key: string) {
	const entry = useChatOutbox
		.getState()
		.entries.find((item) => item.request.idempotencyKey === key);
	if (!entry) return;
	entry.release();
	useChatOutbox.setState(({ entries }) => ({
		entries: entries.filter((item) => item !== entry),
	}));
}

function update(key: string, patch: Partial<OutgoingMessage>) {
	useChatOutbox.setState(({ entries }) => ({
		entries: entries.map((item) =>
			item.request.idempotencyKey === key ? { ...item, ...patch } : item,
		),
	}));
}

/**
 * 服务端列表确认可先于 POST 返回；同一消息只保留服务端版本。
 *
 * @remarks 只能在列表已经显示出这些消息之后调用，否则气泡会消失一拍再重建。
 */
export function reconcileChatOutbox(messages: ChatMessage[]) {
	for (const message of messages) {
		const entry = useChatOutbox
			.getState()
			.entries.find(
				(item) =>
					item.request.idempotencyKey === message.client_message_id &&
					item.request.id === message.conversation_id &&
					item.message.sender.id === message.sender.id,
			);
		if (entry) remove(entry.request.idempotencyKey);
	}
}

export function clearChatOutbox() {
	for (const entry of useChatOutbox.getState().entries) entry.release();
	useChatOutbox.setState({ entries: [] });
	stopExtraQualities();
	clearSentPreviews();
}

useSessionStore.subscribe((state, previous) => {
	if (state.sessionVersion !== previous.sessionVersion) clearChatOutbox();
});

/** 同步接管附件并插入本地气泡，然后独立完成上传与发送。 */
export function enqueueChatMessage(qc: QueryClient, request: ChatSendRequest): Promise<void> {
	if (
		useChatOutbox
			.getState()
			.entries.some((item) => item.request.idempotencyKey === request.idempotencyKey)
	)
		return Promise.resolve();
	const images = request.images ?? [];
	const releases = images.map(({ task }) => task.retain());
	const message: ChatMessage = {
		...request.draft,
		id: `local:${request.idempotencyKey}`,
		client_message_id: request.idempotencyKey,
		conversation_id: request.id,
		type: request.input.type,
		content: request.input.content,
		media: images.map(({ id, task }) => ({
			id,
			url: task.result?.url ?? task.previewURL,
			mime_type: task.file.type,
			size: task.file.size,
			// 视频上传后不返回宽高，用本机读到的占位
			width: task.result?.width || knownVideoInfo(task.file)?.width,
			height: task.result?.height || knownVideoInfo(task.file)?.height,
			...(request.input.type === "file" ? { name: task.file.name } : {}),
		})),
		reactions: [],
		is_deleted: false,
		created_at: new Date().toISOString(),
	};
	const entry: OutgoingMessage = {
		message,
		request,
		status: images.some(({ task }) => !task.result) ? "uploading" : "sending",
		progress: 0,
		release: () => {
			for (const release of releases) release();
		},
	};
	useChatOutbox.setState(({ entries }) => ({ entries: [...entries, entry] }));
	void fillVideoSize(entry);
	return deliver(qc, entry);
}

/** 刚选好就发出的视频还没读到宽高，读到后补上，占位才和画面一致。 */
async function fillVideoSize({ message, request }: OutgoingMessage) {
	const file = request.images?.[0]?.task.file;
	if (request.input.type !== "video" || !file || message.media?.[0]?.width) return;
	const { width, height } = await readVideoInfo(file);
	const current = useChatOutbox
		.getState()
		.entries.find((item) => item.request.idempotencyKey === request.idempotencyKey);
	if (!width || !current || current.status === "sent") return;
	update(request.idempotencyKey, {
		message: {
			...current.message,
			media: current.message.media?.map((media) => ({ ...media, width, height })),
		},
	});
}

/** 等到没有正在上传的消息。 */
function uploadsSettled(signal: AbortSignal) {
	const busy = () =>
		useChatOutbox.getState().entries.some(({ status }) => status === "uploading");
	return new Promise<void>((resolve, reject) => {
		const check = () => {
			if (!signal.aborted && busy()) return;
			stop();
			signal.removeEventListener("abort", check);
			if (signal.aborted) reject(signal.reason);
			else resolve();
		};
		const stop = useChatOutbox.subscribe(check);
		signal.addEventListener("abort", check);
		check();
	});
}

export function retryChatMessage(qc: QueryClient, key: string): Promise<void> {
	const entry = useChatOutbox
		.getState()
		.entries.find((item) => item.request.idempotencyKey === key);
	if (entry?.status !== "failed") return Promise.resolve();
	return deliver(qc, entry);
}

/** 取消还在压缩或上传的消息，气泡直接拿掉；已经提交给服务器的不动。 */
export function cancelChatMessage(key: string) {
	const entry = useChatOutbox
		.getState()
		.entries.find((item) => item.request.idempotencyKey === key);
	if (entry?.status === "uploading") remove(key);
}

async function deliver(qc: QueryClient, entry: OutgoingMessage) {
	const { request } = entry;
	const key = request.idempotencyKey;
	const images = request.images ?? [];
	const version = useSessionStore.getState().sessionVersion;
	const active = () =>
		useSessionStore.getState().sessionVersion === version &&
		useChatOutbox.getState().entries.some((item) => item.request.idempotencyKey === key);
	let uploading = images.some(({ task }) => !task.result);
	update(key, { status: uploading ? "uploading" : "sending", error: undefined });
	try {
		let input = request.input;
		let video: ReturnType<typeof sentVideo>;
		if (images.length) {
			const uploaded = await Promise.allSettled(
				images.map(({ task }) =>
					task.upload(() => {
						if (!active()) return;
						const bytes = images.reduce((sum, image) => sum + image.task.file.size, 0);
						const progress = bytes
							? Math.round(
									images.reduce(
										(sum, image) =>
											sum +
											image.task.file.size *
												(image.task.result ? 100 : image.task.progress),
										0,
									) / bytes,
								)
							: 100;
						update(key, {
							progress,
							step: images.length === 1 ? images[0].task.step : undefined,
						});
					}),
				),
			);
			if (!active()) return;
			const failure = uploaded.find((result) => result.status === "rejected");
			if (failure?.status === "rejected") throw failure.reason;
			let content = input.content ?? "";
			const mediaIDs = images.map(({ id, task }) => {
				const result = task.result;
				if (!result) throw new Error("媒体尚未上传完成");
				if (input.type !== "file") keepSentPreview(result.id, task); // 文件气泡不显示画面
				content = content.replaceAll(`![img:${id}]`, `![img:${result.id}]`);
				return result.id;
			});
			input = { ...input, content, media_ids: mediaIDs };
			if (input.type === "video") {
				video = sentVideo(images[0].task.file);
				input.video_qualities = video?.qualities;
			}
		}
		if (!active()) return;
		uploading = false;
		update(key, { status: "sending", progress: 100, step: undefined });
		if (request.after) {
			await request.after.catch(() => undefined);
			if (!active()) return;
		}
		const response = await sendChatMessage(request.id, input, key);
		if (!active()) return;
		if (video) {
			const [, ...extras] = video.qualities;
			void sendExtraQualities(response, video.file, extras, uploadsSettled);
		}
		const messagesKey = chatKeys.messages(request.id);
		const interrupted = qc.isFetching({ queryKey: messagesKey }) > 0;
		await qc.cancelQueries({ queryKey: messagesKey });
		if (!active()) return;
		const message = { ...response, client_message_id: key };
		// 列表可能先一步收到并更新过这条消息，回应里的已读状态更旧
		const placed =
			hasMessage(qc, request.id, message.id) || placeMessage(qc, request.id, message);
		// 查询观察者接管后再移除，避免缓存通知与 Zustand 更新之间气泡短暂消失。
		update(key, { message, status: "sent" });
		// 回应已经是完整的消息，只有打断了别处的更新或列表放不进这条时才重新取
		if (interrupted || !placed) void qc.invalidateQueries({ queryKey: messagesKey });
		void qc.invalidateQueries({ queryKey: chatKeys.conversations() });
	} catch (error) {
		if (!active()) return;
		update(key, {
			status: "failed",
			error: messageDeliveryError(
				error,
				uploading,
				request.input.type in MEDIA_LABELS
					? (request.input.type as keyof typeof MEDIA_LABELS)
					: undefined,
			),
		});
	}
}
