import type { CommentEmoteRef } from "@entities/comment/model/types";
import { isImageURL } from "@shared/lib/url";
import {
	type EmojiLayout,
	type EmojiOnlyToken,
	emojiOnlyLayout,
	emojiOnlyTokens,
	emojiStillSrc,
} from "@shared/ui/emoji-text";
import {
	extractImageIds,
	stripImagePlaceholders,
} from "@shared/ui/rich-text-input/use-rich-text-input";
import type { ChatMedia, ChatMessage } from "../model/types";
import { parseChatLinks } from "./chat-links";

/** 无需气泡外壳包裹的聊天媒体展示形态。 */
export type ChatStandaloneMediaLayout =
	| { kind: "image"; media: ChatMedia; caption?: string }
	| { kind: "gallery"; media: ChatMedia[]; caption?: string }
	| { kind: "video"; media: ChatMedia; caption?: string; captionMedia?: ChatMedia[] }
	| { kind: "voice"; media: ChatMedia; caption?: string }
	| { kind: "file"; media: ChatMedia; caption?: string }
	| {
			kind: "sticker";
			src: string;
			originalUrl: string;
			alt: string;
			label: string;
			customEmojiID?: string;
			relation?: "owned" | "favorited" | "none";
	  }
	| { kind: "emoji"; items: EmojiOnlyToken[]; layout: Exclude<EmojiLayout, "inline"> };

/**
 * 判定消息是否为可脱去气泡壳直接呈现的图片、合并多图、视频、语音、文件或贴纸/大表情消息。
 *
 * - 纯图片、合并多图（含联邦带配文多图）、视频消息均以独立媒体卡片呈现（有配文时附在媒体下方）；
 * - 语音消息以播放条呈现，语音内容的文字附在下方，Bot 发的也一样；
 * - 文件消息以可下载的卡片呈现，说明文字附在下方；
 * - 只发 1–4 个表情（小表情或贴纸）时脱去气泡，尺寸取 emoji-size 的共用规则；
 * - 带 `![img:id]` 占位符与文字穿插的图文混排、超过 4 个表情、可拼接表情、含行内联邦表情、分享卡、Bot 回复与投票保留原气泡或卡片形态。
 */
export function resolveStandaloneChatMedia(
	message: ChatMessage,
	emoteMap?: Record<string, CommentEmoteRef>,
): ChatStandaloneMediaLayout | null {
	if (message.is_deleted || message.poll) {
		return null;
	}
	if (message.type === "voice" || message.type === "file") {
		const media = message.media?.[0];
		const caption = (message.content ?? "").trim();
		return media ? { kind: message.type, media, ...(caption ? { caption } : {}) } : null;
	}
	if (message.sender.is_bot) {
		return null;
	}
	if (message.type === "video") {
		const media = message.media ?? [];
		if (media.length === 0) {
			return null;
		}
		const videoMedia =
			media.find((item) => item.mime_type.toLowerCase().startsWith("video/")) ?? media[0];
		const captionMedia = media.filter((item) => item !== videoMedia);
		const caption = (message.content ?? "").trim();
		return {
			kind: "video",
			media: videoMedia,
			...(caption ? { caption } : {}),
			...(caption && captionMedia.length > 0 ? { captionMedia } : {}),
		};
	}
	if (message.type === "image") {
		const media = message.media ?? [];
		if (media.length === 0) {
			return null;
		}
		const rawContent = message.content ?? "";
		const caption = stripImagePlaceholders(rawContent).trim();
		const hasInlinePlaceholders = extractImageIds(rawContent).length > 0;
		if (
			caption !== "" &&
			hasInlinePlaceholders &&
			(!caption.includes("://") || !parseChatLinks(caption).linkOnly)
		) {
			return null;
		}
		if (media.some((item) => item.emoji_size !== undefined)) {
			if (caption === "" && media.length === 1 && media[0].emoji_size === "sticker") {
				const sticker = media[0];
				return {
					kind: "sticker",
					src: sticker.thumbnail || sticker.url,
					originalUrl: sticker.url,
					alt: sticker.alt || "贴纸表情",
					label: sticker.alt ? `查看表情 ${sticker.alt}` : "查看图片",
				};
			}
			return null;
		}
		if (media.length === 1) {
			return {
				kind: "image",
				media: media[0],
				...(caption ? { caption } : {}),
			};
		}
		return {
			kind: "gallery",
			media,
			...(caption ? { caption } : {}),
		};
	}
	if (message.type === "text" && emoteMap) {
		// 只发 1–4 个表情时脱去气泡；可拼接表情是拼图，留在气泡里无缝横排
		const items = emojiOnlyTokens(message.content ?? "", emoteMap);
		const layout = emojiOnlyLayout(items);
		if (
			!items ||
			layout === "inline" ||
			items.some(({ ref }) => ref.combinable || !isImageURL(emojiStillSrc(ref)))
		) {
			return null;
		}
		return { kind: "emoji", items, layout };
	}
	return null;
}
