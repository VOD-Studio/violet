import { createChunkedUpload } from "@entities/media/lib/chunked-upload";
import { attachVideoQuality, dropVideoQuality } from "../api/client";
import { compressExtra } from "../lib/compress-video";
import type { ExtraQuality } from "../lib/video-quality";
import type { ChatMessage } from "./types";

const uploadFile = createChunkedUpload({ purpose: "chat" });

let controller = new AbortController();

/** 退出登录后不再替之前的账号补传。 */
export function stopExtraQualities() {
	controller.abort();
	controller = new AbortController();
}

/**
 * 视频发出后在后台再压几份更省流量的给看的人选。
 *
 * @param file 发出去的那份，每一份都从上一份接着压。
 * @param settled 等到没有别的消息在上传，补传不和它们抢带宽。
 */
export async function sendExtraQualities(
	{ id, conversation_id }: Pick<ChatMessage, "id" | "conversation_id">,
	file: File,
	qualities: readonly ExtraQuality[],
	settled: (signal: AbortSignal) => Promise<void>,
) {
	const { signal } = controller;
	let source = file;
	for (const [index, quality] of qualities.entries()) {
		try {
			await settled(signal);
			const smaller = await compressExtra(source, quality, signal);
			source = smaller;
			await settled(signal);
			const uploaded = await uploadFile(smaller, { signal });
			signal.throwIfAborted();
			await attachVideoQuality(conversation_id, id, quality, uploaded.file_id);
		} catch {
			if (signal.aborted) return;
			// 一档不成，剩下的多半也不成；看的人不用再等
			for (const rest of qualities.slice(index)) {
				await dropVideoQuality(conversation_id, id, rest).catch(() => {});
			}
			return;
		}
	}
}
