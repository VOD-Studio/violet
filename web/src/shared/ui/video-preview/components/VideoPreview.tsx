import { useFilePreviewVariant } from "@shared/ui/file-preview/file-preview-context";
import { cn } from "cn";
import { useState } from "react";
import type { VideoMetadata, VideoPreviewProps } from "../types/video-preview-types";
import { VideoInfo } from "./VideoInfo";
import { VideoPlayer } from "./VideoPlayer";

/** 文件预览里的视频：查看器中铺满可用高度，其余位置按 16:9 摆放并附上文件信息。 */
export function VideoPreview({ url, name, poster, metadata, className }: VideoPreviewProps) {
	const viewer = useFilePreviewVariant() === "viewer";
	const [own, setOwn] = useState<VideoMetadata>({});
	return (
		<div className={cn("overflow-hidden rounded-xl", className)}>
			<VideoPlayer
				url={url}
				name={name}
				poster={poster}
				onMetadata={setOwn}
				className={viewer ? "size-full" : "aspect-video w-full"}
			/>
			{metadata && <VideoInfo {...own} {...metadata} />}
		</div>
	);
}
