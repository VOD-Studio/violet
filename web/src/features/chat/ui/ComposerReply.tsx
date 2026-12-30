import { stripPlaceholdersForPreview } from "@shared/ui/rich-text-input/use-rich-text-input";
import { Button, iconProps } from "@violet/ui";
import { X } from "lucide-react";
import type { ChatMessage } from "../model/types";

function previewText(message: ChatMessage) {
	const text = stripPlaceholdersForPreview(message.content ?? "", message.mentions).trim();
	if (text) return text;
	switch (message.type) {
		case "image":
			return "图片消息";
		case "video":
			return "视频消息";
		case "voice":
			return "语音消息";
		case "file":
			return message.media?.[0]?.name || "文件消息";
		case "music_share":
			return message.music_share?.title ? `歌曲：${message.music_share.title}` : "音乐分享";
		default:
			return "文本消息";
	}
}

/** 输入栏上方正在回复的消息。 */
export function ComposerReply({
	message,
	onCancel,
}: {
	message: ChatMessage;
	onCancel: () => void;
}) {
	return (
		<div className="flex h-13 items-center gap-2.5 pt-2.5 ps-4.5 pe-2 text-sm">
			<div className="min-w-0 flex-1 leading-snug">
				<p className="truncate font-semibold text-primary">
					<span className="sr-only">回复 </span>
					{message.sender.display_name || message.sender.username}
				</p>
				<p className="truncate text-muted-foreground">{previewText(message)}</p>
			</div>
			<Button
				aria-label="取消回复"
				iconOnly
				onClick={onCancel}
				size="sm"
				variant="ghost"
				className="size-10.5 rounded-full text-muted-foreground"
			>
				<X {...iconProps(18)} />
			</Button>
		</div>
	);
}
