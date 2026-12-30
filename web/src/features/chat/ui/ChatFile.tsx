import { formatFileSize, getExtension } from "@shared/ui/file-preview/utils/mime-utils";
import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { Download } from "lucide-react";
import type { OutgoingMessage } from "../model/chat-outbox";
import type { ChatMedia } from "../model/types";
import { FilePage } from "./FilePage";

export interface ChatFileProps {
	media: ChatMedia;
	/** 没有气泡时自己带底。 */
	framed?: boolean;
	mine?: boolean;
	sending?: Pick<OutgoingMessage, "status" | "progress">;
}

/** 聊天文件：一张纸、文件名和大小，点击整行下载；上传时纸里的水随进度涨高。 */
export function ChatFile({ media, framed = false, mine = false, sending }: ChatFileProps) {
	const name = media.name || "未命名文件";
	const extension = getExtension(name);
	const stem = extension ? name.slice(0, -extension.length - 1) : name;
	const uploading = sending?.status === "uploading";
	// 还没发出去的文件只有本地预览地址
	const local = media.url.startsWith("blob:");
	const className = cn(
		"flex w-75 max-w-full items-center gap-3 rounded-[14px] py-0.5 text-start text-foreground",
		framed && "border border-edge-hairline/70 bg-card px-3 py-2.5",
	);
	const body = (
		<>
			<FilePage
				name={name}
				mimeType={media.mime_type}
				mine={mine && !framed}
				level={uploading ? sending.progress / 100 : undefined}
			/>
			<span className="min-w-0 flex-1">
				<span title={name} className="flex font-semibold whitespace-nowrap">
					<span className="truncate">{stem}</span>
					{extension && `.${name.slice(-extension.length)}`}
				</span>
				<span className="block text-[13px] tabular-nums text-muted-foreground">
					{uploading
						? `正在上传 ${sending.progress}%`
						: sending?.status === "failed"
							? "没传上去"
							: formatFileSize(media.size)}
				</span>
			</span>
			{!local && (
				<span
					aria-hidden="true"
					className="grid w-8.5 shrink-0 place-items-center opacity-75"
				>
					<Download {...iconProps(20)} />
				</span>
			)}
		</>
	);
	if (local) return <div className={className}>{body}</div>;
	return (
		<a
			href={media.url}
			download={name}
			aria-label={`下载 ${name}`}
			className={cn(
				className,
				"focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
			)}
		>
			{body}
		</a>
	);
}
