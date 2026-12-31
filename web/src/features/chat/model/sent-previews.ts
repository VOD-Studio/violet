import type { ImageUploadTask } from "@shared/lib/image-upload-task";
import type { ChatMessage } from "./types";

/** 保留多少个本机预览，超出后最早的改用服务器地址；还在屏幕上的不算在内。 */
const KEPT = 40;

const previews = new Map<string, { url: string; viewers: number; release: () => void }>();

/** 图片和视频上传后，发送者继续看本机的那份，不重新下载。mediaID 是服务器上的媒体编号。 */
export function keepSentPreview(mediaID: string, task: ImageUploadTask) {
	if (!/^(image|video)\//.test(task.file.type) || previews.has(mediaID)) return;
	for (const [id, { viewers }] of previews) {
		if (previews.size < KEPT) break;
		if (viewers === 0) dropSentPreview(id);
	}
	previews.set(mediaID, { url: task.previewURL, viewers: 0, release: task.retain() });
}

/** 气泡挂载期间占住它显示的预览，正在看的不会被清掉。返回放手函数。 */
export function holdSentPreviews(message: ChatMessage) {
	const held = (message.media ?? []).flatMap(({ id }) => previews.get(id) ?? []);
	for (const preview of held) preview.viewers++;
	return () => {
		for (const preview of held) preview.viewers--;
	};
}

function dropSentPreview(mediaID: string) {
	previews.get(mediaID)?.release();
	previews.delete(mediaID);
}

export function clearSentPreviews() {
	for (const id of [...previews.keys()]) dropSentPreview(id);
}

/** 把自己刚发出的媒体换成本机预览；图片只换缩略图，看大图仍用服务器地址。没有可换的返回原消息。 */
export function withSentPreviews(message: ChatMessage): ChatMessage {
	if (!message.media?.some((media) => previews.has(media.id))) return message;
	return {
		...message,
		media: message.media.map((media) => {
			const url = previews.get(media.id)?.url;
			if (!url) return media;
			return media.mime_type.startsWith("video/")
				? {
						...media,
						url,
						qualities: media.qualities?.map((item) =>
							item.url === media.url ? { ...item, url } : item,
						),
					}
				: { ...media, thumbnail: url };
		}),
	};
}
