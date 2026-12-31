import { VideoPlayer, type VideoSnapshot } from "@shared/ui/video-preview";
import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { X } from "lucide-react";
import { useMemo } from "react";
import { videoSources } from "../lib/video-sources";
import type { OutgoingMessage } from "../model/chat-outbox";
import type { ChatMedia } from "../model/types";
import { FillingDrop } from "./FillingDrop";

/** 横的和竖的视频各用一种宽度，rem。 */
const WIDE = 21.25;
const NARROW = 13.5;
/** 太扁或太长的视频裁到这个比例，控制条才放得下。 */
const MIN_RATIO = 0.56;
const MAX_RATIO = 2.4;

export interface ChatVideoProps {
	media: ChatMedia;
	sending?: Pick<OutgoingMessage, "status" | "progress">;
	/** 取消上传，只在上传时用到。 */
	onCancel?: () => void;
	onExpand?: (media: ChatMedia, snapshot: VideoSnapshot) => void;
}

/** 消息里的视频：先按宽高占好位置，点开就地播放，右上角放大；上传时中间的水滴随进度涨满。 */
export function ChatVideo({ media, sending, onCancel, onExpand }: ChatVideoProps) {
	const { width, height } = media;
	const sources = useMemo(() => videoSources(media), [media]);
	// 不知道宽高时按 16:9 占位，取到以后也不改，免得下面的消息跳动
	const ratio =
		width && height ? Math.max(MIN_RATIO, Math.min(width / height, MAX_RATIO)) : 16 / 9;
	const uploading = sending?.status === "uploading";
	return (
		<div
			className="relative max-w-full text-(--image-overlay-foreground)"
			style={{ width: `${ratio < 1 ? NARROW : WIDE}rem` }}
		>
			<VideoPlayer
				size="compact"
				url={media.url}
				sources={sources}
				name={media.alt || "聊天视频"}
				poster={media.thumbnail}
				onExpand={onExpand && ((snapshot) => onExpand(media, snapshot))}
				className={cn("w-full rounded-[14px]", uploading && "[&_button]:invisible")}
				style={{ aspectRatio: ratio }}
			/>
			{uploading && (
				<div className="absolute inset-0 grid place-items-center">
					<span className="grid size-14.5 place-items-center rounded-full bg-(--image-overlay-strong)">
						<FillingDrop level={sending.progress / 100} />
					</span>
					{onCancel && (
						<button
							type="button"
							aria-label="取消发送视频"
							onClick={onCancel}
							className="absolute top-2 right-2 grid size-9 place-items-center rounded-full bg-(--image-overlay-strong) transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current pointer-coarse:after:absolute pointer-coarse:after:-inset-1"
						>
							<X {...iconProps(16)} />
						</button>
					)}
				</div>
			)}
		</div>
	);
}
