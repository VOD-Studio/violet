import { useImageRetry } from "@shared/hooks/use-image-retry";
import {
	emojiMotionSrc,
	emojiSizeClass,
	emojiStillSrc,
	tierSizeClass,
} from "@shared/ui/emoji-text";
import { PhotoStack } from "@shared/ui/photo-stack";
import type { VideoSnapshot } from "@shared/ui/video-preview";
import { cn } from "cn";
import { ImageOff } from "lucide-react";
import { type CSSProperties, type ReactNode, useState } from "react";
import type { ChatStandaloneMediaLayout } from "../lib/chat-media-layout";
import type { ChatMedia } from "../model/types";
import { ChatEmojiImage } from "./ChatEmojiImage";
import { ChatFile, type ChatFileProps } from "./ChatFile";
import { ChatVideo } from "./ChatVideo";

export interface ChatStandaloneMediaProps {
	layout: ChatStandaloneMediaLayout;
	mine: boolean;
	/** 外面已有气泡；引用、说明和底色由气泡负责。 */
	inBubble?: boolean;
	sending?: ChatFileProps["sending"];
	/** 取消还没传完的视频。 */
	onCancelSending?: () => void;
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
	onVideo?: (media: ChatMedia, snapshot: VideoSnapshot) => void;
}

const MIN_SINGLE_RATIO = 0.45;
const MAX_SINGLE_RATIO = 2.2;
const MAX_SINGLE_WIDTH = 340;
const MAX_SINGLE_HEIGHT = 360;

/** 别的站点发来的图片常不带宽高，加载出来之前先占这么大。 */
const PENDING_SIZE = { width: 216, height: 216 };

/** 加载过的图片的实际宽高，再次显示时直接按它占位，不用再撑开一次。 */
const loadedSizes = new Map<string, { width: number; height: number }>();

function singleImageStyle(media: Pick<ChatMedia, "width" | "height">): CSSProperties | undefined {
	if (!media.width || !media.height || media.width <= 0 || media.height <= 0) {
		return undefined;
	}
	const ratio = Math.min(
		MAX_SINGLE_RATIO,
		Math.max(MIN_SINGLE_RATIO, media.width / media.height),
	);
	let width = Math.min(media.width, MAX_SINGLE_WIDTH);
	let height = Math.round(width / ratio);
	if (height > MAX_SINGLE_HEIGHT) {
		height = MAX_SINGLE_HEIGHT;
		width = Math.round(height * ratio);
	}
	return { width, height, aspectRatio: String(ratio) };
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

function SingleImage({
	media,
	onImage,
}: {
	media: ChatMedia;
	onImage: ChatStandaloneMediaProps["onImage"];
}) {
	const { attempt, waiting, failed, onError, retry } = useImageRetry();
	const local = media.thumbnail?.startsWith("blob:");
	const src = media.thumbnail || media.url;
	const [loaded, setLoaded] = useState(() => loadedSizes.get(src));
	const style = singleImageStyle(media) ?? (loaded && singleImageStyle(loaded));
	return (
		<button
			type="button"
			aria-label={failed ? "图片没加载出来，点击重试" : "查看图片"}
			onClick={(event) => (failed ? retry() : onImage(media, event.currentTarget))}
			className={cn(
				"group/photo relative block overflow-hidden rounded-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
				style || failed ? "bg-muted/30" : "bg-muted",
			)}
		>
			{failed ? (
				<span className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground">
					<ImageOff aria-hidden="true" className="size-4 shrink-0" />
					图片没加载出来，点击重试
				</span>
			) : (
				<img
					key={attempt}
					src={src}
					alt={media.alt || "聊天图片"}
					style={style ?? PENDING_SIZE}
					className={cn(
						"block max-h-90 w-full max-w-85 object-cover",
						// 还不知道多大时不露出来，免得先看到裁成方形的半张图
						(waiting || !style) && "opacity-0",
					)}
					onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) => {
						// 有的 SVG 没有自带宽高，就用占位的大小显示
						const size = width && height ? { width, height } : PENDING_SIZE;
						loadedSizes.set(src, size);
						setLoaded(size);
					}}
					loading={local ? "eager" : "lazy"}
					decoding={local ? "sync" : "auto"}
					draggable={false}
					onError={onError}
				/>
			)}
		</button>
	);
}

/**
 * 图片、合并多图、视频、文件、联邦贴纸与只发表情的消息：
 * 单图按自然比例呈现，多图以可切换堆叠卡呈现，视频就地播放并可放大；
 * 只发 1–4 个表情时按 emoji-size 的两档放大，不套气泡。
 */
export function ChatStandaloneMedia({
	layout,
	mine,
	inBubble = false,
	sending,
	onCancelSending,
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
				<ChatFile framed={!inBubble} media={layout.media} mine={mine} sending={sending} />
				{captionSlot}
			</div>
		);
	}

	if (layout.kind === "video") {
		return (
			<div
				data-chat-standalone-media="video"
				className={cn("flex flex-col", mine ? "items-end" : "items-start")}
			>
				{replyCapsule}
				<ChatVideo
					media={layout.media}
					sending={sending}
					onCancel={onCancelSending}
					onExpand={onVideo}
				/>
				{captionSlot}
			</div>
		);
	}

	if (layout.kind === "image") {
		return (
			<div
				data-chat-standalone-media="image"
				className={cn("flex flex-col", mine ? "items-end" : "items-start")}
			>
				{replyCapsule}
				<SingleImage media={layout.media} onImage={onImage} />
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
				"flex max-w-full flex-col",
				inBubble ? "w-85 p-2" : "w-64 sm:w-72",
				mine ? "items-end" : "items-start",
			)}
		>
			{replyCapsule}
			<PhotoStack
				className="w-full"
				align={mine ? "end" : "start"}
				stageClassName={inBubble ? "w-full" : "w-56 max-w-full sm:w-64"}
				aspectClass={galleryAspectClass(layout.media[0])}
				followOnCollapse={false}
				images={stackImages}
				onImageOpen={(index, trigger) => openGalleryItem(index, trigger ?? null)}
			/>
			{captionSlot}
		</div>
	);
}
