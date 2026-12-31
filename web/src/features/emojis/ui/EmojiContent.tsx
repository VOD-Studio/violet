import { toEmojiToken } from "@entities/emoji/model/token";
import type { Emoji } from "@entities/emoji/model/types";
import { contentImageUrl } from "@shared/lib/image-url";
import { isImageURL } from "@shared/lib/url";

/** 表情的图片或文本内容，外层选项负责提供可访问名称。 */
export interface EmojiContentProps {
	emoji: Emoji;
	/** 图片最多显示多宽，按两倍屏取图；默认是小格子的大小。 */
	size?: "small" | "large";
}

/** 表情原图有的上百 KB，几十上百张一起显示时只取够清楚的宽度。 */
const IMAGE_WIDTH = { small: 96, large: 160 };

/** 图片名称由所在选项或回应按钮播报，图片本身不重复提供名称。 */
export function EmojiContent({ emoji, size = "small" }: EmojiContentProps) {
	if (emoji.meta?.type === 4) {
		return toEmojiToken(emoji);
	}
	const source = emoji.gif_url || emoji.url;
	if (!isImageURL(source)) {
		return emoji.text_content ?? emoji.name.replace(/^\[|\]$/g, "");
	}
	return (
		<img
			src={contentImageUrl(source, { width: IMAGE_WIDTH[size] })}
			alt=""
			loading="lazy"
			onError={(event) => {
				// 缩图来不及生成时用原图
				const { currentTarget: image } = event;
				if (image.getAttribute("src") !== source) image.src = source;
			}}
			data-custom-emoji-id={emoji.custom_emoji_id}
			data-relation={emoji.relation}
		/>
	);
}
