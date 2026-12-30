import { stripPlaceholdersForPreview } from "@shared/ui/rich-text-input/use-rich-text-input";
import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { File, Film, Mic } from "lucide-react";
import type { ChatMessageReference } from "../model/types";

interface MessageReplyPreviewProps {
	reference: ChatMessageReference;
	onClick?: () => void;
}

/** 引用快照只展示预览文本，原消息删除后不再提供跳转。 */
export function MessageReplyPreview({ reference, onClick }: MessageReplyPreviewProps) {
	const fallback =
		reference.type === "image"
			? "图片消息"
			: reference.type === "video"
				? "视频消息"
				: reference.type === "voice"
					? "语音消息"
					: reference.type === "file"
						? reference.media?.name || "文件消息"
						: reference.type === "tweet_share"
							? "分享了一条推文"
							: reference.type === "music_share"
								? "分享了一首歌曲"
								: "文本消息";
	const content = reference.is_deleted
		? reference.is_recalled
			? "消息已撤回"
			: "消息已删除"
		: stripPlaceholdersForPreview(reference.content ?? "").trim() || fallback;
	const className =
		"mb-1.5 flex w-full min-w-0 items-center gap-2 rounded-[11px] bg-(--chat-quote,--alpha(var(--foreground)/5%)) px-2.75 py-1.5 text-left text-sm leading-normal text-foreground";
	const body = (
		<>
			<div className="min-w-0 flex-1">
				<p className="truncate font-semibold text-(--chat-quote-name,var(--selected-foreground))">
					{reference.sender.display_name}
				</p>
				<p className="truncate">{content}</p>
			</div>
			{reference.type === "image" && reference.media && !reference.is_deleted && (
				<img
					alt="引用的聊天图片"
					className="size-10 shrink-0 rounded object-cover"
					src={reference.media.thumbnail ?? reference.media.url}
				/>
			)}
			{(reference.type === "video" ||
				reference.type === "voice" ||
				reference.type === "file") &&
				!reference.is_deleted && (
					<span
						aria-hidden="true"
						className="flex size-10 shrink-0 items-center justify-center rounded bg-foreground/10 text-muted-foreground"
					>
						{reference.type === "video" ? (
							<Film {...iconProps(18)} />
						) : reference.type === "voice" ? (
							<Mic {...iconProps(18)} />
						) : (
							<File {...iconProps(18)} />
						)}
					</span>
				)}
		</>
	);
	if (!onClick || reference.is_deleted) {
		return <div className={className}>{body}</div>;
	}
	return (
		<button
			aria-label={`跳转到${reference.sender.display_name}的引用消息`}
			className={cn(
				className,
				"transition-colors hover:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-ring",
			)}
			onClick={onClick}
			type="button"
		>
			{body}
		</button>
	);
}
