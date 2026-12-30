import { toInlineEmoji, toInlineEmojis } from "@entities/emoji/lib/inline-emoji";
import type { Emoji } from "@entities/emoji/model/types";
import { useChunkedUpload } from "@entities/media/hooks/use-chunked-upload";
import { useAllEmojis } from "@features/emojis/api/queries";
import { isStickerEmoji } from "@features/emojis/model/emoji-catalog";
import { EmojiPicker } from "@features/emojis/ui/EmojiPicker";
import { RichTextInput, type RichTextInputProps } from "@shared/ui/rich-text-input/RichTextInput";
import { useMemo } from "react";
import { useChatMotion } from "../hooks/use-chat-motion";

interface ChatRichInputProps
	extends Omit<RichTextInputProps, "emojis" | "active" | "uploadFile" | "renderEmojiPicker"> {
	uploadPurpose?: string;
	/** 聊天发送场景传入：点击自定义表情或大表情（size=2）直接发送，不写入输入框。 */
	onInstantEmoji?: (emoji: Emoji) => void;
}

/** 聊天输入的表情与上传适配，不依赖评论业务或批注上下文。 */
export function ChatRichInput({
	uploadPurpose = "chat",
	onInstantEmoji,
	...props
}: ChatRichInputProps) {
	const { data: emojiGroups } = useAllEmojis();
	const emojis = useMemo(() => toInlineEmojis(emojiGroups ?? []), [emojiGroups]);
	const motion = useChatMotion();
	const { uploadFile } = useChunkedUpload({ purpose: uploadPurpose, shrinkImages: true });
	return (
		<RichTextInput
			{...props}
			emojis={emojis}
			uploadFile={uploadFile}
			renderEmojiPicker={({ onSelect, ...pickerProps }) => (
				<EmojiPicker
					{...pickerProps}
					align="end"
					className="chat-lake"
					shouldCloseOnSelect={(emoji) =>
						Boolean(onInstantEmoji && isStickerEmoji(emoji)) ||
						pickerProps.closeOnSelect
					}
					onSelect={(emoji, element) => {
						if (onInstantEmoji && isStickerEmoji(emoji)) {
							motion?.launchFrom(element);
							onInstantEmoji(emoji);
							return;
						}
						onSelect(toInlineEmoji(emoji));
					}}
				/>
			)}
		/>
	);
}
