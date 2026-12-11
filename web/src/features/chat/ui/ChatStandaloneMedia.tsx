import { PhotoStack } from "@shared/ui/photo-stack";
import { cn } from "cn";
import type { CSSProperties, ReactNode } from "react";
import type { ChatStandaloneMediaLayout } from "../lib/chat-media-layout";
import type { ChatMedia } from "../model/types";

export interface ChatStandaloneMediaProps {
	layout: ChatStandaloneMediaLayout;
	mine: boolean;
	reply?: ReactNode;
	onImage: (
		media: Pick<ChatMedia, "url" | "thumbnail" | "width" | "height">,
		triggerElement: HTMLElement,
	) => void;
	onGalleryOpen?: (
		media: readonly ChatMedia[],
		index: number,
		triggerElement: HTMLElement | null,
	) => void;
}

const MIN_SINGLE_RATIO = 0.45;
const MAX_SINGLE_RATIO = 2.2;

function singleImageStyle(media: ChatMedia): CSSProperties | undefined {
	if (!media.width || !media.height || media.width <= 0 || media.height <= 0) {
		return undefined;
	}
	const ratio = Math.min(
		MAX_SINGLE_RATIO,
		Math.max(MIN_SINGLE_RATIO, media.width / media.height),
	);
	return { aspectRatio: String(ratio) };
}

function galleryAspectClass(first: ChatMedia | undefined): string {
	if (!first?.width || !first?.height || first.width <= 0 || first.height <= 0) {
		return "aspect-square";
	}
	const ratio = first.width / first.height;
	if (ratio > 1.2) return "aspect-4/3";
	if (ratio < 0.85) return "aspect-3/4";
	return "aspect-square";
}

/**
 * 纯图片、合并多图与贴纸/大表情消息的无气泡展示：
 * 单图按自然比例裸图呈现，多图以可切换堆叠卡呈现，自定义表情与大表情按微信/QQ 风格无气泡大图呈现。
 */
export function ChatStandaloneMedia({
	layout,
	mine,
	reply,
	onImage,
	onGalleryOpen,
}: ChatStandaloneMediaProps) {
	const replyCapsule = reply ? (
		<div
			className={cn(
				"mb-1.5 max-w-64 rounded-xl border border-border/60 bg-muted/65 px-2.5 py-1.5 text-sm sm:max-w-72",
				mine ? "self-end" : "self-start",
			)}
		>
			{reply}
		</div>
	) : null;

	if (layout.kind === "sticker") {
		return (
			<div
				data-chat-standalone-media="sticker"
				className={cn("flex flex-col", mine ? "items-end" : "items-start")}
			>
				{replyCapsule}
				<button
					type="button"
					aria-label={layout.label}
					onClick={(event) =>
						onImage(
							{ url: layout.originalUrl, thumbnail: layout.src },
							event.currentTarget,
						)
					}
					className="group/sticker block rounded-xl transition-transform hover:scale-[1.03] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
				>
					<img
						src={layout.src}
						alt={layout.alt}
						data-emoji="true"
						data-custom-emoji-id={layout.customEmojiID}
						data-relation={layout.relation}
						className="block max-h-32 max-w-32 object-contain"
						loading="lazy"
						draggable={false}
					/>
				</button>
			</div>
		);
	}

	if (layout.kind === "image") {
		const { media } = layout;
		return (
			<div
				data-chat-standalone-media="image"
				className={cn("flex flex-col", mine ? "items-end" : "items-start")}
			>
				{replyCapsule}
				<button
					type="button"
					aria-label="查看图片"
					onClick={(event) => onImage(media, event.currentTarget)}
					className="group/photo relative block overflow-hidden rounded-2xl border border-edge-hairline/70 bg-muted/30 shadow-xs transition-transform active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
				>
					<img
						src={media.thumbnail || media.url}
						alt={media.alt || "聊天图片"}
						style={singleImageStyle(media)}
						className="block max-h-80 max-w-64 object-cover sm:max-w-72"
						loading="lazy"
						draggable={false}
					/>
				</button>
			</div>
		);
	}

	const stackImages = layout.media.map((item, index) => ({
		src: item.thumbnail || item.url,
		alt: item.alt || `聊天图片 ${index + 1}`,
	}));

	return (
		<div
			data-chat-standalone-media="gallery"
			className={cn(
				"flex w-64 max-w-full flex-col sm:w-72",
				mine ? "items-end" : "items-start",
			)}
		>
			{replyCapsule}
			<PhotoStack
				className="w-full"
				stageClassName="w-[82%]"
				aspectClass={galleryAspectClass(layout.media[0])}
				expandable={false}
				overlay
				images={stackImages}
				onImageOpen={(index, trigger) => {
					if (onGalleryOpen) {
						onGalleryOpen(layout.media, index, trigger ?? null);
					} else if (trigger && layout.media[index]) {
						onImage(layout.media[index], trigger);
					}
				}}
			/>
		</div>
	);
}
