/**
 * 全站表情表 → [name] 占位符映射，供消息正文渲染 emote。
 */
import type { CommentEmoteRef } from "@entities/comment/model/types";
import { isCombinableEmoji } from "@entities/emoji/model/combinable";
import { defaultEmojiLegacyToken, toEmojiToken } from "@entities/emoji/model/token";
import { useAllEmojis } from "@features/emojis/api/queries";
import { useMemo } from "react";

/**
 * 按分组顺序构建 `[token]` → 表情图映射。
 * 同名 token 保留先出现分组不覆写，并为未冲突的内置默认表情保留历史短名兼容。
 */
export function useEmojiEmoteMap(): Record<string, CommentEmoteRef> {
	const { data: groups = [] } = useAllEmojis();
	return useMemo(() => {
		const map: Record<string, CommentEmoteRef> = {};
		for (const group of groups) {
			for (const emoji of group.emojis) {
				const key = toEmojiToken(emoji);
				if (key in map) {
					continue;
				}
				const combinable = isCombinableEmoji(emoji, group);
				map[key] = {
					url: emoji.url || emoji.text_content || "",
					gif_url: emoji.gif_url,
					size: emoji.meta?.size,
					...(combinable ? { combinable: true } : {}),
				};
			}
		}
		for (const group of groups) {
			for (const emoji of group.emojis) {
				const legacy = defaultEmojiLegacyToken(emoji);
				if (!legacy || legacy in map) {
					continue;
				}
				const combinable = isCombinableEmoji(emoji, group);
				map[legacy] = {
					url: emoji.url || emoji.text_content || "",
					gif_url: emoji.gif_url,
					size: emoji.meta?.size,
					...(combinable ? { combinable: true } : {}),
				};
			}
		}
		return map;
	}, [groups]);
}
