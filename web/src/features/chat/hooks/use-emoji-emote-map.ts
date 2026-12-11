/**
 * 全站表情表 → [name] 占位符映射，供消息正文渲染 emote。
 */
import { defaultEmojiLegacyToken, toEmojiToken } from "@entities/emoji/model/token";
import { useAllEmojis } from "@features/emojis/api/queries";
import { useMemo } from "react";

/**
 * 按分组顺序构建 `[token]` → 表情图映射。
 * 同名 token 保留先出现分组不覆写，并为未冲突的内置默认表情保留历史短名兼容。
 */
export function useEmojiEmoteMap(): Record<
	string,
	{ url: string; gif_url?: string; size?: number }
> {
	const { data: groups = [] } = useAllEmojis();
	return useMemo(() => {
		const map: Record<string, { url: string; gif_url?: string; size?: number }> = {};
		for (const group of groups) {
			for (const emoji of group.emojis) {
				const key = toEmojiToken(emoji);
				if (key in map) {
					continue;
				}
				map[key] = {
					url: emoji.url || emoji.text_content || "",
					gif_url: emoji.gif_url,
					size: emoji.meta?.size,
				};
			}
		}
		for (const group of groups) {
			for (const emoji of group.emojis) {
				const legacy = defaultEmojiLegacyToken(emoji);
				if (!legacy || legacy in map) {
					continue;
				}
				map[legacy] = {
					url: emoji.url || emoji.text_content || "",
					gif_url: emoji.gif_url,
					size: emoji.meta?.size,
				};
			}
		}
		return map;
	}, [groups]);
}
