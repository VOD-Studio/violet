import { stripImagePlaceholders } from "@shared/ui/rich-text-input/use-rich-text-input";
import type { ChatMedia, ChatMessage } from "../model/types";

/** 无需气泡外壳包裹的聊天媒体展示形态。 */
export type ChatStandaloneMediaLayout =
	| { kind: "image"; media: ChatMedia }
	| { kind: "gallery"; media: ChatMedia[] };

/**
 * 判定消息是否为可脱去气泡壳直接呈现的纯图片或纯多图消息。
 *
 * 图文混排、含行内联邦表情、推文/音乐分享、Bot 回复与投票消息均保留原气泡或卡片形态。
 */
export function resolveStandaloneChatMedia(message: ChatMessage): ChatStandaloneMediaLayout | null {
	if (message.is_deleted || message.type !== "image" || message.sender.is_bot || message.poll) {
		return null;
	}
	const media = message.media ?? [];
	if (media.length === 0) {
		return null;
	}
	const caption = stripImagePlaceholders(message.content ?? "").trim();
	if (caption !== "") {
		return null;
	}
	if (media.some((item) => item.emoji_size !== undefined)) {
		return null;
	}
	if (media.length === 1) {
		return { kind: "image", media: media[0] };
	}
	return { kind: "gallery", media };
}
