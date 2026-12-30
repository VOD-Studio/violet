import { cn } from "cn";
import { File, Globe, MessageCircle, Mic, Music } from "lucide-react";
import { parseChatLinks } from "../lib/chat-links";
import type { ChatMessage } from "../model/types";

/** 一条消息缩成的小方块：有画面用画面，没有就用图标。 */
export function MessageGist({ message, className }: { message: ChatMessage; className?: string }) {
	const media = message.media?.[0];
	const picture =
		media && message.type !== "file" && message.type !== "voice"
			? (media.thumbnail ?? (media.mime_type.startsWith("image/") ? media.url : undefined))
			: message.music_share?.cover_url;
	const box = "size-11 shrink-0 rounded-xl";
	if (picture) return <img alt="" src={picture} className={cn(box, "object-cover", className)} />;
	const Icon = iconOf(message);
	return (
		<span
			aria-hidden="true"
			className={cn(box, "grid place-items-center bg-selected text-primary", className)}
		>
			<Icon className="size-5.5" />
		</span>
	);
}

function iconOf({ type, content }: ChatMessage) {
	if (type === "file") return File;
	if (type === "voice") return Mic;
	if (type === "music_share") return Music;
	const links = type === "tweet_share" || parseChatLinks(content ?? "").links.length > 0;
	return links ? Globe : MessageCircle;
}
