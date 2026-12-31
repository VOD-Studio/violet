import { ImagePreview, useImagePreview } from "@shared/ui/image-preview";
import { VideoLightbox, type VideoSnapshot } from "@shared/ui/video-preview";
import { Forward } from "lucide-react";
import { type Ref, useImperativeHandle, useState } from "react";
import { useMessageActions } from "../hooks/use-message-actions";
import { canForward } from "../lib/message-tools";
import { videoSources } from "../lib/video-sources";
import type { ChatMedia, ChatMessage } from "../model/types";
import type { ChatMessageContentProps } from "./ChatMessageContent";

export interface ChatMediaLightboxesHandle {
	openImage: NonNullable<ChatMessageContentProps["onImage"]>;
	openImages: (medias: readonly ChatMedia[], index: number, trigger: HTMLElement | null) => void;
	openVideo: (media: ChatMedia, snapshot: VideoSnapshot) => void;
}

export interface ChatMediaLightboxesProps {
	ref: Ref<ChatMediaLightboxesHandle>;
	/** 这张图片所在的消息，省略或找不到时不能转发。 */
	messageOf?: (url: string) => ChatMessage | undefined;
}

/** 独立隔离图片与视频灯箱状态，开关预览时不触发聊天消息列表重渲染。 */
export function ChatMediaLightboxes({ ref, messageOf }: ChatMediaLightboxesProps) {
	const actions = useMessageActions();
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

	const shown = imagePreview.open && messageOf?.(imagePreview.images[imagePreview.currentIndex]);
	const forward =
		actions && shown && canForward(shown)
			? { label: "转发", icon: Forward, onSelect: () => actions.forward(shown, true) }
			: undefined;

	return (
		<>
			<ImagePreview
				action={forward}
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
						sources: videoSources(videoPreview.media),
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
