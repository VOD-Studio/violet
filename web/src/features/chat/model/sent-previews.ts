import type { ImageUploadTask } from "@shared/lib/image-upload-task";
import type { ChatMessage } from "./types";

/** 保留多少个本机预览，超出后最早的改用服务器地址。 */
const KEPT = 40;

const previews = new Map<string, { url: string; release: () => void }>();

/** 图片和视频上传后，发送者继续看本机的那份，不重新下载。mediaID 是服务器上的媒体编号。 */
export function keepSentPreview(mediaID: string, task: ImageUploadTask) {
	if (!/^(image|video)\//.test(task.file.type) || previews.has(mediaID)) return;
	previews.set(mediaID, { url: task.previewURL, release: task.retain() });
	const [oldest] = previews.keys();
	if (previews.size > KEPT) dropSentPreview(oldest);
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
				? { ...media, url }
				: { ...media, thumbnail: url };
		}),
	};
}
