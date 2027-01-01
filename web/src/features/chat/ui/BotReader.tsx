import type { CommentEmoteRef } from "@entities/comment/model/types";
import type { ChatMessage } from "../model/types";
import { ChatMessageContent, type ChatMessageContentProps } from "./ChatMessageContent";
import { SidePanel } from "./SidePanel";

export interface BotReaderProps extends Pick<ChatMessageContentProps, "onImage"> {
	message: ChatMessage;
	viewerID: string;
	emoteMap: Record<string, CommentEmoteRef>;
	onClose: () => void;
}

/** 占满对话，接着读灵伴的一条长回复。 */
export function BotReader({ message, viewerID, emoteMap, onImage, onClose }: BotReaderProps) {
	return (
		<SidePanel
			title={message.sender.display_name}
			className="md:w-full md:rounded-none"
			onClose={onClose}
		>
			<section
				aria-label="正文"
				// biome-ignore lint/a11y/noNoninteractiveTabindex: 正文里可能没有能聚焦的东西，键盘要能滚动
				tabIndex={0}
				className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5.5 pt-3.5 pb-12.5 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring md:px-8"
			>
				<ChatMessageContent
					content={message.content ?? ""}
					emote={{ ...emoteMap, ...message.custom_emote }}
					mentions={message.mentions}
					viewerID={viewerID}
					variant="bot"
					onImage={onImage}
					className="mx-auto max-w-170 text-[17px] leading-[1.72] wrap-anywhere"
				/>
			</section>
		</SidePanel>
	);
}
