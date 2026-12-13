import {
	COMBINABLE_EMOJI_TYPE,
	isCombinableEmoji,
	TEXT_EMOJI_TYPE,
	TEXT_GROUP_TYPE,
} from "@entities/emoji/model/combinable";
import { emojiKey } from "@entities/emoji/model/recent";
import type { Emoji, EmojiGroup } from "@entities/emoji/model/types";
import type { MineCustomEmojis } from "@features/customemoji/model/types";

const LARGE_EMOJI_SIZE = 2;

/** 公开分组保持统一密度，最近使用可混合三种密度。 */
export type EmojiDensity = "small" | "large" | "text";

/** 当前入口可见的表情目录；分组元数据已合并到每个条目。 */
export interface EmojiDirectory {
	groups: readonly EmojiGroup[];
	/** null 表示入口隐藏个人表情；等待个人请求时使用空集合。 */
	personal: MineCustomEmojis | null;
	/** system:<数字 ID> 与 custom:<UUID> 分开索引，不依赖临时负数 ID。 */
	byKey: ReadonlyMap<string, Emoji>;
}

/**
 * 继承分组元数据，保留单个表情覆盖；颜文字组始终按原文插入。
 *
 * @param personal - null 排除个人表情，不把不可见的缓存条目加入索引。
 */
export function createEmojiDirectory(
	groups: readonly EmojiGroup[],
	personal: MineCustomEmojis | null,
): EmojiDirectory {
	const byKey = new Map<string, Emoji>();
	const normalizedGroups = groups.map((group) => {
		const emojis = group.emojis.map((emoji) => {
			const meta = { ...group.meta, ...emoji.meta };
			if (group.type === TEXT_GROUP_TYPE) {
				meta.type = TEXT_EMOJI_TYPE;
			} else if (isCombinableEmoji(emoji, group)) {
				meta.combinable = true;
			}
			const normalized = { ...emoji, meta };
			byKey.set(emojiKey(normalized), normalized);
			return normalized;
		});
		return { ...group, emojis };
	});

	if (personal) {
		for (const collection of [personal.owned, personal.favorited]) {
			for (const emoji of collection) {
				byKey.set(emojiKey(emoji), emoji);
			}
		}
	}
	return { groups: normalizedGroups, personal, byKey };
}

/** 不同密度的最近记录分区显示，避免把大表情压进小格；可拼接表情归入小格便于连续点选。 */
export function getEmojiDensity(emoji: Emoji): EmojiDensity {
	if (emoji.meta?.type === TEXT_EMOJI_TYPE) {
		return "text";
	}
	if (isCombinableEmoji(emoji)) {
		return "small";
	}
	if (emoji.custom_emoji_id || emoji.meta?.size === LARGE_EMOJI_SIZE) {
		return "large";
	}
	return "small";
}

/** 公开分组沿用分组规格；可拼接分组强制小格排列以便连续拼接选图。 */
export function getEmojiGroupDensity(group: EmojiGroup): EmojiDensity {
	if (group.type === TEXT_GROUP_TYPE) {
		return "text";
	}
	if (group.meta?.combinable || group.meta?.type === COMBINABLE_EMOJI_TYPE) {
		return "small";
	}
	if (group.meta?.size === LARGE_EMOJI_SIZE) {
		return "large";
	}
	return "small";
}

/**
 * 表情在当前站点是否被禁用。
 * 导入本站的 B 站表情包不再继承 B 站原站的会员/购买锁定，启用分组内的表情全员可用。
 */
export function getEmojiUnavailableReason(_emoji: Emoji): string | undefined {
	return undefined;
}

/**
 * 自定义表情与非可拼接的 size=2 大表情按贴纸语义处理（聊天中点击即发、无气泡大图展示）。
 * 可拼接表情（type=8 或 combinable=true）需在输入框中连续插入拼接，不走贴纸即发。
 */
export function isStickerEmoji(emoji: Emoji): boolean {
	if (emoji.meta?.type === TEXT_EMOJI_TYPE || isCombinableEmoji(emoji)) {
		return false;
	}
	return Boolean(emoji.custom_emoji_id) || emoji.meta?.size === LARGE_EMOJI_SIZE;
}
