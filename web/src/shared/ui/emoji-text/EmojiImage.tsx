import type { CommentEmoteRef } from "@entities/comment/model/types";
import { cn } from "cn";
import { type ImgHTMLAttributes, useState } from "react";
import { type EmojiLayout, emojiMotionSrc, emojiSizeClass, emojiStillSrc } from "./emoji-size";

/** {@link EmojiImage} 的属性。 */
export interface EmojiImageProps
	extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "alt" | "children"> {
	/** 含方括号的占位符，作为 alt */
	token: string;
	emojiRef: CommentEmoteRef;
	layout: EmojiLayout;
	/** 外层可聚焦控件聚焦或按下时由父组件置为 true，与悬停一起触发动图 */
	playing?: boolean;
}

/**
 * 按两档尺寸渲染一个表情；贴纸先显示静态图，悬停或 playing 时切到动图。
 */
export function EmojiImage({
	token,
	emojiRef,
	layout,
	playing = false,
	className,
	onPointerEnter,
	onPointerLeave,
	...rest
}: EmojiImageProps) {
	const [hovered, setHovered] = useState(false);
	const motion = emojiMotionSrc(emojiRef);
	const src = motion && (hovered || playing) ? motion : emojiStillSrc(emojiRef);
	return (
		<img
			{...rest}
			src={src}
			alt={token}
			data-emoji-combinable={emojiRef.combinable ? "true" : undefined}
			data-custom-emoji-id={emojiRef.custom_emoji_id}
			data-relation={emojiRef.custom_emoji_id ? (emojiRef.relation ?? "none") : undefined}
			className={cn(
				"inline-block object-contain",
				emojiSizeClass(emojiRef, layout),
				className,
			)}
			loading="lazy"
			draggable={false}
			onPointerEnter={(event) => {
				setHovered(true);
				onPointerEnter?.(event);
			}}
			onPointerLeave={(event) => {
				setHovered(false);
				onPointerLeave?.(event);
			}}
		/>
	);
}
