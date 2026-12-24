import { VideoPlayer, type VideoSnapshot } from "@shared/ui/video-preview";
import type { ChatMedia } from "../model/types";

/** 小窗口的长边上限，rem。 */
const LONG_SIDE = 20;
/** 太扁或太长的视频裁到这个比例，控制条才放得下。 */
const MIN_RATIO = 0.56;
const MAX_RATIO = 2.4;

export interface ChatVideoProps {
	media: ChatMedia;
	onExpand?: (media: ChatMedia, snapshot: VideoSnapshot) => void;
}

/** 消息里的视频：先按宽高占好位置，点开就地播放，右上角放大。 */
export function ChatVideo({ media, onExpand }: ChatVideoProps) {
	const { width, height } = media;
	// 不知道宽高时按 16:9 占位，取到以后也不改，免得下面的消息跳动
	const ratio =
		width && height ? Math.max(MIN_RATIO, Math.min(width / height, MAX_RATIO)) : 16 / 9;
	return (
		<VideoPlayer
			size="compact"
			url={media.url}
			name={media.alt || "聊天视频"}
			poster={media.thumbnail}
			onExpand={onExpand && ((snapshot) => onExpand(media, snapshot))}
			className="max-w-full rounded-2xl"
			style={{ aspectRatio: ratio, width: `${LONG_SIDE * Math.min(1, ratio)}rem` }}
		/>
	);
}
