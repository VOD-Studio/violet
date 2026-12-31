import type { Post } from "@entities/post/model/types";
import { CroppedImage } from "@shared/ui/image-cropper/CroppedImage";
import { cn } from "cn";
import { useMemo, useState } from "react";

/** 屏幕像素密度各准备一档。 */
const DENSITIES = [1, 2, 3];

export interface PostCoverProps {
	post: Pick<Post, "title" | "cover_image">;
	/** 整张图最宽显示多少像素，裁掉的两侧也算；首帧据此选图。 */
	width: number;
	/**
	 * 可能请求的图片宽度，从小到大。
	 *
	 * @default `width` 的一、二、三倍
	 */
	widths?: readonly number[];
	/** 首屏最大的一张传 true，尽早下载。 */
	priority?: boolean;
	/** 太小写不下标题时传 true，没有封面就只留水色。 */
	compact?: boolean;
	className?: string;
}

/** 文章封面，铺满容器。没有封面或封面加载失败时是一块水色，写着标题。 */
export function PostCover({
	post,
	width,
	widths,
	priority = false,
	compact = false,
	className,
}: PostCoverProps) {
	// 引用不变，CroppedImage 才不会每次渲染都重新测量
	const candidates = useMemo(
		() => widths ?? DENSITIES.map((density) => width * density),
		[width, widths],
	);
	const [failed, setFailed] = useState("");
	if (!post.cover_image || failed === post.cover_image) {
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
			width={width}
			widths={candidates}
			loading={priority ? "eager" : "lazy"}
			fetchPriority={priority ? "high" : undefined}
			className={cn("size-full", className)}
			onError={() => setFailed(post.cover_image)}
		/>
	);
}
