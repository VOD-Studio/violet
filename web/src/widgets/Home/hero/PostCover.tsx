import type { Post } from "@entities/post/model/types";
import { CroppedImage } from "@shared/ui/image-cropper/CroppedImage";
import { cn } from "cn";

export interface PostCoverProps {
	post: Pick<Post, "title" | "cover_image">;
	/** 可能请求的图片宽度，从小到大。 */
	widths: readonly number[];
	/** 首屏最大的一张传 true，尽早下载。 */
	priority?: boolean;
	/** 太小写不下标题时传 true，没有封面就只留水色。 */
	compact?: boolean;
	className?: string;
}

/** 文章封面，铺满容器。没有封面时是一块水色，写着标题。 */
export function PostCover({
	post,
	widths,
	priority = false,
	compact = false,
	className,
}: PostCoverProps) {
	if (!post.cover_image) {
		return (
			<span
				className={cn(
					"flex size-full items-end bg-linear-to-br from-(--lake-mine-from) to-(--lake-mine-to) p-[8%] text-primary-foreground",
					className,
				)}
			>
				{!compact && (
					<span className="line-clamp-3 font-semibold text-sm leading-snug">
						{post.title}
					</span>
				)}
			</span>
		);
	}
	return (
		<CroppedImage
			fillContainer
			src={post.cover_image}
			widths={widths}
			loading={priority ? "eager" : "lazy"}
			fetchPriority={priority ? "high" : undefined}
			className={cn("size-full", className)}
		/>
	);
}
