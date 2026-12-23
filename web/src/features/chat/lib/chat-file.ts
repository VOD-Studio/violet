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
