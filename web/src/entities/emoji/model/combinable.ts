import type { Emoji, EmojiGroup } from "./types";

/** 文字分组（颜文字组）的分组类型值 */
export const TEXT_GROUP_TYPE = 1;
/** 颜文字的单个表情类型值 */
export const TEXT_EMOJI_TYPE = 4;
/** B 站 emote.type=8：可拼接组合表情（行内无缝相连，而非单图贴纸） */
export const COMBINABLE_EMOJI_TYPE = 8;

/**
 * 判断表情是否应按可拼接行内模式处理。
 *
 * 与后端 domain/emoji/meta.go 的 IsCombinableInGroup 保持一致：
 * 非颜文字、非自定义表情，且表情自身或所属分组标记 combinable=true 或 type=8。
 */
export function isCombinableEmoji(
	emoji: Emoji,
	group?: Pick<EmojiGroup, "type" | "meta">,
): boolean {
	if (group?.type === TEXT_GROUP_TYPE || emoji.meta?.type === TEXT_EMOJI_TYPE) {
		return false;
	}
	if (emoji.custom_emoji_id) {
		return false;
	}
	return Boolean(
		emoji.meta?.combinable ||
			emoji.meta?.type === COMBINABLE_EMOJI_TYPE ||
			group?.meta?.combinable ||
			group?.meta?.type === COMBINABLE_EMOJI_TYPE,
	);
}
