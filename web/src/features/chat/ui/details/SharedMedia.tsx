import { Play } from "lucide-react";
import { useMessageSearch } from "../../api/message-tools";
import type { ChatMedia } from "../../model/types";
import type { ChatMediaLightboxesHandle } from "../ChatMediaLightboxes";
import { OlderButton } from "./OlderButton";

export interface SharedMediaProps {
	conversationID: string;
	onImages: ChatMediaLightboxesHandle["openImages"];
	onVideo: ChatMediaLightboxesHandle["openVideo"];
}

const isVideo = (media: ChatMedia) => media.mime_type.startsWith("video/");

/** 会话里发过的图片和视频，新的在前。 */
export function SharedMedia({ conversationID, onImages, onVideo }: SharedMediaProps) {
	const found = useMessageSearch(conversationID, { kind: "media" });
	const items = found.messages
		.filter((message) => !message.is_deleted)
		.flatMap((message) =>
			message.type === "voice" || message.type === "file"
				? []
				: (message.media ?? [])
						.filter((media) => !media.emoji_size)
						.map((media) => ({ key: `${message.id}:${media.id}`, media })),
		);
	const images = items.map(({ media }) => media).filter((media) => !isVideo(media));
	return (
		<>
			{items.length > 0 && (
				<div className="grid grid-cols-3 gap-1.5 pt-2.5">
					{items.map(({ key, media }) => {
						const video = isVideo(media);
						const src = media.thumbnail || (video ? undefined : media.url);
						return (
							<button
								key={key}
								type="button"
								aria-label={media.alt || (video ? "播放视频" : "查看图片")}
								className="relative aspect-square cursor-zoom-in overflow-hidden rounded-xl bg-selected focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
								onClick={(event) => {
									const origin = event.currentTarget;
									if (!video)
										return onImages(images, images.indexOf(media), origin);
									onVideo(media, {
										origin,
										time: 0,
										playing: true,
										resume: () => {},
									});
								}}
							>
								{src && (
									<img
										alt=""
										loading="lazy"
										decoding="async"
										draggable={false}
										src={src}
										className="size-full object-cover"
									/>
								)}
								{video && (
									<span
										aria-hidden="true"
										className="absolute inset-0 m-auto grid size-9 place-items-center rounded-full bg-(--image-overlay-strong) text-(--image-overlay-foreground)"
									>
										<Play className="size-4 fill-current" />
									</span>
								)}
							</button>
						);
					})}
				</div>
			)}
			<OlderButton found={found} empty={items.length === 0} emptyText="还没有图片和视频" />
		</>
	);
}
