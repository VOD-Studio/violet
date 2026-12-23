import {
	formatFileSize,
	getExtension,
	getFileInfo,
} from "@shared/ui/file-preview/utils/mime-utils";
import { cn } from "cn";
import { Download } from "lucide-react";
import type { ChatMedia } from "../model/types";

const CARD =
	"flex w-64 max-w-full items-center gap-2.5 rounded-2xl border border-edge-hairline/70 bg-card p-2 pe-3 text-start text-foreground shadow-xs sm:w-72";

/** 聊天文件卡片：类型、文件名和大小，点击整张卡片下载。 */
export function ChatFile({ media }: { media: ChatMedia }) {
	const name = media.name || "未命名文件";
	const { icon: Icon } = getFileInfo(media.mime_type, name);
	const extension = getExtension(name).toUpperCase();
	// 还没发出去的文件只有本地预览地址，进度和失败原因由旁边的发送状态显示
	const local = media.url.startsWith("blob:");
	const body = (
		<>
			<span
				aria-hidden="true"
				className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"
			>
				<Icon className="size-5" />
			</span>
			<span className="min-w-0 flex-1">
				<span
					title={name}
					className="line-clamp-2 break-all text-sm font-medium leading-snug"
				>
					{name}
				</span>
				<span className="block text-xs tabular-nums text-muted-foreground">
					{extension && `${extension} · `}
					{formatFileSize(media.size)}
				</span>
			</span>
			{!local && (
				<Download aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
			)}
		</>
	);
	if (local) return <div className={CARD}>{body}</div>;
	return (
		<a
			href={media.url}
			download={name}
			aria-label={`下载 ${name}`}
			className={cn(
				CARD,
				"transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
			)}
		>
			{body}
		</a>
	);
}
