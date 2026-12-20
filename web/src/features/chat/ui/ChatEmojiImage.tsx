import { originalImageUrl } from "@shared/lib/image-url";
import { cn } from "cn";
import { useState } from "react";
import type { ChatMedia } from "../model/types";

/** {@link ChatEmojiImage} 的属性。 */
export interface ChatEmojiImageProps {
	/** 静态图；贴纸默认显示它 */
	src: string;
	/** 贴纸的动图，悬停、聚焦或按下时切换过去；没有时始终显示 src */
	motionSrc?: string;
	/** 含方括号的占位符 */
	alt: string;
	/** 作用在 img 上的尺寸与对齐 */
	className?: string;
	/** 作用在外层按钮上，用于行内对齐 */
	buttonClassName?: string;
	customEmojiID?: string;
	relation?: string;
	combinable?: boolean;
	/** 提供时外层渲染为可聚焦按钮，点按打开大图 */
	onOpen?: (
		media: Pick<ChatMedia, "url" | "thumbnail" | "width" | "height">,
		triggerElement: HTMLElement,
	) => void;
}

/**
 * 聊天里的单个图片表情。贴纸先显示静态图，指针悬停或键盘聚焦时播放动图；
 * 保留 data-custom-emoji-id 与 data-relation，右键或菜单键可打开收藏菜单。
 */
export function ChatEmojiImage({
	src,
	motionSrc,
	alt,
	className,
	buttonClassName,
	customEmojiID,
	relation,
	combinable,
	onOpen,
}: ChatEmojiImageProps) {
	const [hovered, setHovered] = useState(false);
	const [focused, setFocused] = useState(false);
	const playing = Boolean(motionSrc) && (hovered || focused);
	const image = (
		<img
			src={playing ? motionSrc : src}
			alt={alt}
			data-emoji="true"
			data-emoji-combinable={combinable ? "true" : undefined}
			data-custom-emoji-id={customEmojiID}
			data-relation={customEmojiID ? (relation ?? "none") : undefined}
			className={cn("object-contain", className)}
			loading="lazy"
			draggable={false}
			onPointerEnter={onOpen ? undefined : () => setHovered(true)}
			onPointerLeave={onOpen ? undefined : () => setHovered(false)}
		/>
	);
	if (!onOpen) return image;
	const original = originalImageUrl(motionSrc ?? src);
	return (
		<button
			type="button"
			aria-label={`查看表情 ${alt}`}
			data-emoji-combinable={combinable ? "true" : undefined}
			className={cn(
				"rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
				buttonClassName,
			)}
			onPointerEnter={() => setHovered(true)}
			onPointerLeave={() => setHovered(false)}
			onFocus={() => setFocused(true)}
			onBlur={() => setFocused(false)}
			onClick={(event) =>
				onOpen({ url: original, thumbnail: motionSrc ?? src }, event.currentTarget)
			}
		>
			{image}
		</button>
	);
}
