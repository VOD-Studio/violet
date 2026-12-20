import type { CommentEmoteRef } from "@entities/comment/model/types";

/**
 * 表情两档：小表情（表情包 meta.size = 1）跟字号走；贴纸（meta.size = 2，
 * 以及用户上传的自定义表情）是独立图片。聊天与评论都从这里取尺寸。
 */
export type EmojiTier = "small" | "sticker";

/**
 * 表情的排布：夹在文字里、整条只有 1 个表情、整条只有 2–4 个表情。
 * 超过 4 个或混有文字一律按 inline。
 */
export type EmojiLayout = "inline" | "single" | "group";

/** 整条消息只发表情时按放大档显示的上限，超过后回到行内尺寸。 */
export const EMOJI_ONLY_MAX_COUNT = 4;

const EMOJI_TOKEN = /\[([^\]]+)\]/g;

/**
 * 两档 × 三种排布的尺寸，单位 px：小表情 20 / 40 / 40，贴纸 28 / 120 / 80。
 * class 写全称而不是拼接，Tailwind 才能扫描到。
 */
const SIZE_CLASS: Record<EmojiTier, Record<EmojiLayout, string>> = {
	small: { inline: "size-5", single: "size-10", group: "size-10" },
	sticker: { inline: "size-7", single: "size-30", group: "size-20" },
};

/** 可拼接表情按高度无缝横排，不参与两档放大。 */
const COMBINABLE_CLASS: Record<EmojiLayout, string> = {
	inline: "h-10 w-auto",
	single: "h-12 w-auto",
	group: "h-12 w-auto",
};

export function emojiTier(ref: Pick<CommentEmoteRef, "size" | "custom_emoji_id">): EmojiTier {
	return ref.custom_emoji_id || ref.size === 2 ? "sticker" : "small";
}

export function emojiSizeClass(ref: CommentEmoteRef, layout: EmojiLayout): string {
	if (ref.combinable) return COMBINABLE_CLASS[layout];
	return tierSizeClass(emojiTier(ref), layout);
}

/** 已知档位时直接取尺寸，供没有表情元数据、只知道是贴纸还是小表情的媒体使用。 */
export function tierSizeClass(tier: EmojiTier, layout: EmojiLayout): string {
	return SIZE_CLASS[tier][layout];
}

/** 已知、可渲染为图片的表情占位符，按出现顺序返回。 */
export interface EmojiOnlyToken {
	token: string;
	ref: CommentEmoteRef;
}

/**
 * 文本去掉空白后若只剩已知表情占位符，返回这些表情；否则返回 null。
 * 不检查数量上限，由 {@link emojiOnlyLayout} 决定排布。
 */
export function emojiOnlyTokens(
	text: string,
	emote: Record<string, CommentEmoteRef> | undefined,
): EmojiOnlyToken[] | null {
	if (!emote) return null;
	const tokens: EmojiOnlyToken[] = [];
	const rest = text.replace(EMOJI_TOKEN, (token) => {
		const ref = emote[token];
		if (!ref) return token;
		tokens.push({ token, ref });
		return "";
	});
	return rest.trim() === "" && tokens.length > 0 ? tokens : null;
}

/**
 * 只发表情时的排布：1 个为 single，2–4 个为 group，超过上限回到 inline。
 * 全部为可拼接表情时视为一张拼图，不受数量上限约束。
 */
export function emojiOnlyLayout(tokens: readonly EmojiOnlyToken[] | null): EmojiLayout {
	if (!tokens || tokens.length === 0) return "inline";
	if (tokens.every(({ ref }) => ref.combinable)) return "group";
	if (tokens.length > EMOJI_ONLY_MAX_COUNT) return "inline";
	return tokens.length === 1 ? "single" : "group";
}

/**
 * 贴纸先显示静态图，悬停、聚焦或点按时才播放动图；小表情没有静态与动态之分的需求，
 * 有动图就直接用动图。
 */
export function emojiStillSrc(ref: CommentEmoteRef): string {
	if (emojiTier(ref) === "sticker" && !ref.combinable) return ref.url || ref.gif_url || "";
	return ref.gif_url || ref.url;
}

/** 贴纸的动图地址；没有动图或不是贴纸时为 undefined。 */
export function emojiMotionSrc(ref: CommentEmoteRef): string | undefined {
	if (emojiTier(ref) !== "sticker" || ref.combinable) return undefined;
	return ref.gif_url && ref.gif_url !== ref.url ? ref.gif_url : undefined;
}

/** 读屏用的表情名：去掉占位符的方括号。 */
export function emojiName(token: string): string {
	return token.replace(/^\[|\]$/g, "");
}
