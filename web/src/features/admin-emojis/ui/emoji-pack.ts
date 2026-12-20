import type { Emoji, EmojiGroup } from "@entities/emoji/model/types";

/** 来源分组，顺序即左栏顺序 */
export const PACK_SOURCES = [
	{
		key: "system",
		label: "系统",
		description: "站点内置的默认表情。",
	},
	{
		key: "bilibili",
		label: "B站同步",
		description: "从 B站拉取，随同步更新。",
	},
	{
		key: "custom",
		label: "本站上传",
		description: "后台上传的表情包，可以增删表情、替换图片。",
	},
] as const;

export type PackSourceKey = (typeof PACK_SOURCES)[number]["key"];

/** 未知来源归到本站上传，避免历史数据从列表里消失 */
export function packSource(group: Pick<EmojiGroup, "source">) {
	return PACK_SOURCES.find((s) => s.key === group.source) ?? PACK_SOURCES[2];
}

export const TEXT_GROUP_TYPE = 1;

/** 分组档位：颜文字没有尺寸；图片组取分组 meta，缺省按小表情 */
export function packSize(group: EmojiGroup): 1 | 2 {
	return group.meta?.size === 2 ? 2 : 1;
}

/** 左栏副标题：数量 · 档位 · 是否停用 */
export function packMeta(group: EmojiGroup): string {
	const kind =
		group.type === TEXT_GROUP_TYPE ? "颜文字" : packSize(group) === 2 ? "贴纸" : "小表情";
	return [`${group.emojis?.length ?? 0} 个`, kind, group.is_enabled ? null : "已停用"]
		.filter(Boolean)
		.join(" · ");
}

/** 包名本身命中搜索词：命中时右栏应展示整包，而不是再按表情名过滤 */
export function packNameMatches(group: Pick<EmojiGroup, "name">, query: string): boolean {
	const q = query.trim().toLowerCase();
	return q !== "" && group.name.toLowerCase().includes(q);
}

/** 单个表情是否命中搜索词：短码、文字、别名任一包含即算（query 已转小写、去空白） */
export function emojiMatches(
	emoji: Pick<Emoji, "name" | "text_content" | "meta">,
	query: string,
): boolean {
	return (
		emoji.name.toLowerCase().includes(query) ||
		Boolean(emoji.text_content?.toLowerCase().includes(query)) ||
		Boolean(emoji.meta?.alias?.toLowerCase().includes(query))
	);
}

/** 按名字找表情：包名或包内任一表情的短码、文字命中都算 */
export function packMatches(group: EmojiGroup, query: string): boolean {
	const q = query.trim().toLowerCase();
	if (!q) return true;
	if (packNameMatches(group, q)) return true;
	return (group.emojis ?? []).some((e) => emojiMatches(e, q));
}
