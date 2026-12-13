import type { InlineEmoji } from "@shared/lib/inline-emoji";
import { isCombinableEmoji, TEXT_EMOJI_TYPE, TEXT_GROUP_TYPE } from "../model/combinable";
import { defaultEmojiLegacyToken, toEmojiToken } from "../model/token";
import type { Emoji, EmojiGroup } from "../model/types";

/** 将表情实体投影为正文编辑器所需的最小显示信息；颜文字不携带图片地址。 */
export function toInlineEmoji(
	emoji: Emoji,
	group?: Pick<EmojiGroup, "type" | "meta">,
): InlineEmoji {
	const token = toEmojiToken(emoji);
	if (group?.type === TEXT_GROUP_TYPE || emoji.meta?.type === TEXT_EMOJI_TYPE) {
		return { token, text: token };
	}
	const combinable = isCombinableEmoji(emoji, group);
	return {
		token,
		src: emoji.gif_url || emoji.url || undefined,
		text: emoji.text_content || emoji.name,
		size: emoji.meta?.size,
		...(combinable ? { combinable: true } : {}),
	};
}

/**
 * 分组只用于业务选择器，编辑器只接收扁平的占位符显示列表。
 * 同名 token 按分组排序保留先出现项；未与其他分组冲突的内置默认表情额外保留历史短名兼容。
 */
export function toInlineEmojis(groups: readonly EmojiGroup[]): InlineEmoji[] {
	const result: InlineEmoji[] = [];
	const claimed = new Set<string>();
	for (const group of groups) {
		for (const raw of group.emojis) {
			const emoji =
				group.type === TEXT_GROUP_TYPE
					? { ...raw, meta: { ...raw.meta, type: TEXT_EMOJI_TYPE } }
					: raw;
			const inline = toInlineEmoji(emoji, group);
			if (claimed.has(inline.token)) {
				continue;
			}
			claimed.add(inline.token);
			result.push(inline);
		}
	}
	for (const group of groups) {
		if (group.type === TEXT_GROUP_TYPE) {
			continue;
		}
		for (const emoji of group.emojis) {
			const legacy = defaultEmojiLegacyToken(emoji);
			if (!legacy || claimed.has(legacy)) {
				continue;
			}
			claimed.add(legacy);
			result.push({ ...toInlineEmoji(emoji, group), token: legacy });
		}
	}
	return result;
}
