import type { CommentEmoteRef } from "@entities/comment/model/types";
import { originalImageUrl } from "@shared/lib/image-url";
import { isImageURL } from "@shared/lib/url";
import { stripImagePlaceholders } from "@shared/ui/rich-text-input/use-rich-text-input";
import type { ChatMedia, ChatMessage } from "../model/types";

/** 无需气泡外壳包裹的聊天媒体展示形态。 */
export type ChatStandaloneMediaLayout =
	| { kind: "image"; media: ChatMedia }
	| { kind: "gallery"; media: ChatMedia[] }
	| {
			kind: "sticker";
			src: string;
			originalUrl: string;
			alt: string;
			label: string;
			customEmojiID?: string;
			relation?: "owned" | "favorited" | "none";
	  };

const SINGLE_EMOJI_TOKEN = /^\[[^[\]]+\]$/;

/**
 * 判定消息是否为可脱去气泡壳直接呈现的纯图片、纯多图或纯单个贴纸/大表情消息。
 *
 * 图文混排、小表情、含行内联邦表情、推文/音乐分享、Bot 回复与投票消息均保留原气泡或卡片形态。
 */
export function resolveStandaloneChatMedia(
	message: ChatMessage,
	emoteMap?: Record<string, CommentEmoteRef>,
): ChatStandaloneMediaLayout | null {
	if (message.is_deleted || message.sender.is_bot || message.poll) {
		return null;
	}
	if (message.type === "image") {
		const media = message.media ?? [];
		if (media.length === 0) {
			return null;
		}
		const caption = stripImagePlaceholders(message.content ?? "").trim();
		if (caption !== "") {
			return null;
		}
		if (media.length === 1 && media[0].emoji_size === "sticker") {
			const sticker = media[0];
			return {
				kind: "sticker",
				src: sticker.thumbnail || sticker.url,
				originalUrl: sticker.url,
				alt: sticker.alt || "贴纸表情",
				label: sticker.alt ? `查看表情 ${sticker.alt}` : "查看图片",
			};
		}
		if (media.some((item) => item.emoji_size !== undefined)) {
			return null;
		}
		if (media.length === 1) {
			return { kind: "image", media: media[0] };
		}
		return { kind: "gallery", media };
	}
	if (message.type === "text" && emoteMap) {
		const trimmed = (message.content ?? "").trim();
		if (!SINGLE_EMOJI_TOKEN.test(trimmed)) {
			return null;
		}
		const ref = emoteMap[trimmed];
		if (!ref || ref.combinable || (!ref.custom_emoji_id && ref.size !== 2)) {
			return null;
		}
		const src = ref.gif_url || ref.url;
		if (!src || !isImageURL(src)) {
			return null;
		}
		return {
			kind: "sticker",
			src,
			originalUrl: originalImageUrl(src),
			alt: trimmed,
			label: `查看表情 ${trimmed}`,
			customEmojiID: ref.custom_emoji_id,
			relation: ref.custom_emoji_id ? (ref.relation ?? "none") : undefined,
		};
	}
	return null;
}
