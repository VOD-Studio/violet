import type { Emoji } from "./types";

const DEFAULT_EMOJI_URL_PREFIX = "/emoji-defaults/";

/**
 * 将表情读模型转换为可插入正文的文本。
 *
 * 系统表情历史数据可能已经包含方括号；自定义表情名称保持展示名，ID 追加在末段。
 * 颜文字直接返回原文，不套用占位符边界。
 */
export function toEmojiToken(emoji: Emoji): string {
	if (emoji.meta?.type === 4) {
		return emoji.text_content ?? emoji.name;
	}
	if (emoji.custom_emoji_id) {
		return `[${emoji.name}:${emoji.custom_emoji_id}]`;
	}
	if (emoji.name.startsWith("[") && emoji.name.endsWith("]")) {
		return emoji.name;
	}
	return `[${emoji.name}]`;
}

/**
 * 内置默认表情（/emoji-defaults/）迁移加前缀前的历史短名占位符。
 * 仅当配置了 meta.alias 时返回 `[alias]`，供查表在无跨组冲突时兼容旧正文。
 */
export function defaultEmojiLegacyToken(emoji: Emoji): string | undefined {
	if (!emoji.url.startsWith(DEFAULT_EMOJI_URL_PREFIX)) {
		return undefined;
	}
	const alias = emoji.meta?.alias?.trim();
	if (!alias) {
		return undefined;
	}
	return alias.startsWith("[") && alias.endsWith("]") ? alias : `[${alias}]`;
}

/**
 * 供选择器提示与辅助文本展示的表情短名。
 * 内置默认表情使用 meta.alias，避免把命名空间前缀暴露在界面文案里。
 */
export function emojiDisplayName(emoji: Emoji): string {
	if (emoji.url.startsWith(DEFAULT_EMOJI_URL_PREFIX)) {
		const alias = emoji.meta?.alias?.trim();
		if (alias) {
			return alias.replace(/^\[|\]$/g, "");
		}
	}
	return emoji.name.replace(/^\[|\]$/g, "");
}
