import { ImagePreview, useImagePreview } from "@shared/ui/image-preview";
import { VideoLightbox, type VideoSnapshot } from "@shared/ui/video-preview";
import { type Ref, useImperativeHandle, useState } from "react";
import type { ChatMedia } from "../model/types";
import type { ChatMessageContentProps } from "./ChatMessageContent";

export interface ChatMediaLightboxesHandle {
	openImage: NonNullable<ChatMessageContentProps["onImage"]>;
	openImages: (medias: readonly ChatMedia[], index: number, trigger: HTMLElement | null) => void;
	openVideo: (media: ChatMedia, snapshot: VideoSnapshot) => void;
}

/** 独立隔离图片与视频灯箱状态，开关预览时不触发聊天消息列表重渲染。 */
export function ChatMediaLightboxes({ ref }: { ref: Ref<ChatMediaLightboxesHandle> }) {
	const imagePreview = useImagePreview();
	const [videoPreview, setVideoPreview] = useState<{
		media: ChatMedia;
		snapshot: VideoSnapshot;
	} | null>(null);
	const [previewNaturalSize, setPreviewNaturalSize] = useState<{ w: number; h: number } | null>(
		null,
	);

	useImperativeHandle(
		ref,
		() => ({
			openImage(media, trigger) {
				const image = trigger.querySelector("img");
				const isOriginal =
					image &&
					new URL(image.currentSrc || image.src, document.baseURI).href ===
						new URL(media.url, document.baseURI).href;
				const width = media.width ?? (isOriginal ? image.naturalWidth : 0);
				const height = media.height ?? (isOriginal ? image.naturalHeight : 0);
				setPreviewNaturalSize(width > 0 && height > 0 ? { w: width, h: height } : null);
				imagePreview.openPreview([media.url], 0, trigger, [media.thumbnail || media.url]);
			},
			openImages(medias, index, trigger) {
				const current = medias[index];
				if (!current) return;
				const image = trigger?.querySelector("img");
				const isOriginal =
					image &&
					new URL(image.currentSrc || image.src, document.baseURI).href ===
						new URL(current.url, document.baseURI).href;
				const width = current.width ?? (isOriginal ? image.naturalWidth : 0);
				const height = current.height ?? (isOriginal ? image.naturalHeight : 0);
				setPreviewNaturalSize(width > 0 && height > 0 ? { w: width, h: height } : null);
				imagePreview.openPreview(
					medias.map((item) => item.url),
					index,
					trigger ?? undefined,
					medias.map((item) => item.thumbnail || item.url),
				);
			},
			openVideo(media, snapshot) {
				setVideoPreview({ media, snapshot });
			},
		}),
		[imagePreview.openPreview],
	);

	return (
		<>
			<ImagePreview
				open={imagePreview.open}
				images={imagePreview.images}
				currentIndex={imagePreview.currentIndex}
				thumbnails={imagePreview.thumbnails}
				triggerElement={imagePreview.triggerElement}
				initialNaturalSize={previewNaturalSize}
				wheelAction="zoom"
				defaultListVisible
				className="chat-lake"
				onClose={imagePreview.closePreview}
				onIndexChange={imagePreview.setCurrentIndex}
			/>
			<VideoLightbox
				video={
					videoPreview && {
						url: videoPreview.media.url,
						name: videoPreview.media.alt || "聊天视频",
						poster: videoPreview.media.thumbnail,
						width: videoPreview.media.width,
						height: videoPreview.media.height,
					}
				}
				snapshot={videoPreview?.snapshot}
				onClose={() => setVideoPreview(null)}
			/>
		</>
	);
}
