import { useEffect, useMemo, useState } from "react";
import type { ChatMessage } from "../model/types";

/** 本机预览的图片，发送成功后会换成服务器上的地址。 */
function hasLocalImage(message: ChatMessage) {
	return Boolean(
		message.media?.some(
			(media) => media.mime_type.startsWith("image/") && media.url.startsWith("blob:"),
		),
	);
}

async function loadImages(message: ChatMessage) {
	await Promise.allSettled(
		(message.media ?? []).map(async (media) => {
			const image = new Image();
			image.src = media.thumbnail || media.url;
			await image.decode?.();
		}),
	);
}

/**
 * 发送成功后，先在后台载入服务器上的图片，载入好再替换本机预览，图片不会空白一下。
 *
 * @remarks 正文里的图片占位符与媒体编号对应，两者一起保留。载入失败也会替换。
 */
export function useSteadyMedia(incoming: ChatMessage): ChatMessage {
	const [shown, setShown] = useState(incoming);
	const holding =
		shown !== incoming &&
		!incoming.is_deleted &&
		shown.client_message_id === incoming.client_message_id &&
		hasLocalImage(shown) &&
		!hasLocalImage(incoming);
	if (!holding && shown !== incoming) setShown(incoming);

	useEffect(() => {
		if (!holding) return;
		let active = true;
		void loadImages(incoming).then(() => {
			if (active) setShown(incoming);
		});
		return () => {
			active = false;
		};
	}, [holding, incoming]);

	return useMemo(
		() => (holding ? { ...incoming, content: shown.content, media: shown.media } : incoming),
		[holding, incoming, shown],
	);
}
