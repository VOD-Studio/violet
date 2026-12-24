import {
	emojiMotionSrc,
	emojiSizeClass,
	emojiStillSrc,
	tierSizeClass,
} from "@shared/ui/emoji-text";
import { PhotoStack } from "@shared/ui/photo-stack";
import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { Maximize2 } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import type { ChatStandaloneMediaLayout } from "../lib/chat-media-layout";
import type { ChatMedia } from "../model/types";
import { ChatEmojiImage } from "./ChatEmojiImage";
import { ChatFile } from "./ChatFile";

export interface ChatStandaloneMediaProps {
	layout: ChatStandaloneMediaLayout;
	mine: boolean;
	reply?: ReactNode;
	/** 附带配文节点（当单图、多图、视频或文件携带非内联配文时展示在媒体下方）。 */
	caption?: ReactNode;
	onImage: (
		media: Pick<ChatMedia, "url" | "thumbnail" | "width" | "height">,
		triggerElement: HTMLElement,
	) => void;
	onGalleryOpen?: (
		media: readonly ChatMedia[],
		index: number,
		triggerElement: HTMLElement | null,
	) => void;
	onVideo?: (media: ChatMedia, triggerElement: HTMLElement) => void;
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
 * 图片、合并多图、视频、联邦贴纸与只发表情消息的无气泡展示：
 * 单图按自然比例呈现，多图以可切换堆叠卡呈现，视频内嵌原生播放器并支持灯箱放大；
 * 只发 1–4 个表情时按 emoji-size 的两档放大，下方只留时间与已读。
 */
export function ChatStandaloneMedia({
	layout,
	mine,
	reply,
	caption,
	onImage,
	onGalleryOpen,
	onVideo,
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

	const captionSlot = caption ? <div className="mt-1.5 max-w-full">{caption}</div> : null;

	if (layout.kind === "emoji") {
		return (
			<div
				data-chat-standalone-media="emoji"
				className={cn("flex flex-col", mine ? "items-end" : "items-start")}
			>
				{replyCapsule}
				<div className="flex flex-wrap items-end gap-1">
					{layout.items.map(({ token, ref }, index) => (
						<ChatEmojiImage
							key={`${token}-${index}`}
							src={emojiStillSrc(ref)}
							motionSrc={emojiMotionSrc(ref)}
							alt={token}
							customEmojiID={ref.custom_emoji_id}
							relation={ref.custom_emoji_id ? (ref.relation ?? "none") : undefined}
							className={cn("block", emojiSizeClass(ref, layout.layout))}
							buttonClassName="block"
							onOpen={onImage}
						/>
					))}
				</div>
			</div>
		);
	}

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
						className={cn("block object-contain", tierSizeClass("sticker", "single"))}
						loading="lazy"
						draggable={false}
					/>
				</button>
			</div>
		);
	}

	if (layout.kind === "file") {
		return (
			<div
				data-chat-standalone-media="file"
				className={cn("flex flex-col", mine ? "items-end" : "items-start")}
			>
				{replyCapsule}
				<ChatFile media={layout.media} />
				{captionSlot}
			</div>
		);
	}

	if (layout.kind === "video") {
		const { media } = layout;
		return (
			<div
				data-chat-standalone-media="video"
				className={cn("flex flex-col", mine ? "items-end" : "items-start")}
			>
				{replyCapsule}
				<div className="group/video relative w-64 max-w-full overflow-hidden rounded-2xl border border-edge-hairline/70 bg-muted/40 shadow-xs sm:w-80">
					{/* biome-ignore lint/a11y/useMediaCaption: 用户上传聊天视频无独立字幕轨道 */}
					<video
						aria-label={media.alt || "聊天视频"}
						src={media.url}
						poster={media.thumbnail}
						controls
						playsInline
						preload="metadata"
						style={singleImageStyle(media)}
						className="block max-h-80 w-full object-contain"
					/>
					{onVideo && (
						<button
							type="button"
							aria-label="放大查看视频"
							title="放大查看视频"
							onClick={(event) => onVideo(media, event.currentTarget)}
							className="absolute end-2 top-2 inline-flex size-7 items-center justify-center rounded-full bg-card/85 text-foreground shadow-sm backdrop-blur-sm transition-opacity hover:bg-card focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:opacity-0 sm:group-hover/video:opacity-100"
						>
							<Maximize2 {...iconProps(14)} />
						</button>
					)}
				</div>
				{captionSlot}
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
				{captionSlot}
			</div>
		);
	}

	const openGalleryItem = (index: number, trigger: HTMLElement | null) => {
		if (onGalleryOpen) {
			onGalleryOpen(layout.media, index, trigger);
		} else if (trigger && layout.media[index]) {
			onImage(layout.media[index], trigger);
		}
	};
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
				followOnCollapse={false}
				overlay
				images={stackImages}
				onImageOpen={(index, trigger) => openGalleryItem(index, trigger ?? null)}
				renderExpanded={({ images }) => (
					<div
						className={cn(
							"grid gap-1",
							images.length === 2 || images.length === 4
								? "grid-cols-2"
								: "grid-cols-3",
						)}
					>
						{images.map((image, index) => (
							<button
								key={`${image.src}-${index}`}
								type="button"
								aria-label={`查看第 ${index + 1} 张图片`}
								onClick={(event) => openGalleryItem(index, event.currentTarget)}
								className="aspect-square overflow-hidden rounded-lg bg-muted/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
							>
								<img
									src={image.src}
									alt={image.alt}
									className="size-full object-cover"
									loading="lazy"
									draggable={false}
								/>
							</button>
						))}
					</div>
				)}
			/>
			{captionSlot}
		</div>
	);
}
