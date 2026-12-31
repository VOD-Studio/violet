import { getExtension } from "@shared/ui/file-preview/utils/mime-utils";

/** 与服务端 api/internal/domain/upload/chat_file.go 的上限和白名单一致，服务端会再核对内容。 */
export const MAX_CHAT_FILE_BYTES = 50 * 1024 * 1024;

const CHAT_FILE_EXTENSIONS = [
	...["pdf", "doc", "xls", "ppt", "docx", "xlsx", "pptx", "odt", "ods", "odp", "epub"],
	...["txt", "log", "md", "csv", "json", "yaml", "yml"],
	...["zip", "rar", "7z", "gz", "tar"],
	...["jpg", "jpeg", "png", "gif", "webp", "heic"],
	...["mp4", "mov", "m4a", "webm", "mkv", "mp3", "wav", "flac", "ogg"],
];

/** 文件选择框的 accept。 */
export const CHAT_FILE_ACCEPT = CHAT_FILE_EXTENSIONS.map((ext) => `.${ext}`).join(",");

/** 不能发送时返回原因。 */
export function chatFileError(file: Pick<File, "name" | "size">): string | undefined {
	if (!CHAT_FILE_EXTENSIONS.includes(getExtension(file.name))) {
		return "不支持发送这种文件，可以压缩成 zip 再发";
	}
	if (file.size <= 0) return "不能发送空文件";
	if (file.size > MAX_CHAT_FILE_BYTES) return "文件大小不能超过 50MB";
	return undefined;
}

/** 草稿里同时放几个视频和文件，每个各发一条消息。 */
export const MAX_DRAFT_FILES = 10;

/** 服务端能当图片处理的格式，其余图片只能以文件发送。 */
const PICTURE_TYPES = /^image\/(jpeg|png|gif|webp|svg\+xml)$/;
const VIDEO_TYPES = /^video\/(mp4|webm|quicktime)$/;
const VIDEO_EXTENSIONS = ["mp4", "webm", "mov"];

export interface SortedChatFiles {
	pictures: File[];
	attachments: { kind: "video" | "file"; file: File }[];
	/** 第一个放不进来的原因。 */
	problem?: string;
}

/** 按能怎么发给文件分类；`asFile` 为真时全部以原文件发送。 */
export function sortChatFiles(files: readonly File[], asFile = false): SortedChatFiles {
	const sorted: SortedChatFiles = { pictures: [], attachments: [] };
	for (const file of files) {
		if (!asFile && PICTURE_TYPES.test(file.type)) {
			sorted.pictures.push(file);
			continue;
		}
		const video = file.type
			? VIDEO_TYPES.test(file.type.toLowerCase())
			: VIDEO_EXTENSIONS.includes(getExtension(file.name));
		const kind = video && !asFile ? "video" : "file";
		// 视频能压缩，超过上限的也先收下，压完再看
		const problem = chatFileError(
			kind === "video" ? { name: file.name, size: Math.min(file.size, 1) } : file,
		);
		if (problem) {
			sorted.problem ??= problem;
			continue;
		}
		sorted.attachments.push({ kind, file });
	}
	return sorted;
}
