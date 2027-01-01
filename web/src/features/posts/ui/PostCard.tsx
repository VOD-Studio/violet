import { getDisplayName } from "@entities/user/model/display-name";
import { toAvatarItem } from "@shared/lib/avatar-user";
import { formatRelativeTime } from "@shared/lib/date";
import { CroppedImage } from "@shared/ui/image-cropper/CroppedImage";
import { SpotlightCard } from "@shared/vendor/react-bits/SpotlightCard";
import { Link } from "@tanstack/react-router";
import { AvatarGroup, iconProps, Tag } from "@violet/ui";
import { ImageOff, Star } from "lucide-react";
import { BLOG_SCOPE, markSharedSource, SharedElement } from "@/shared/lib/view-transition";

import type { Post } from "../model/types";

/**
 * PostCardProps - PostCard 组件属性
 */
export interface PostCardProps {
	/** 文章数据 */
	post: Post;
	/**
	 * 卡片视觉尺寸变体，支持虚拟列表大小不一不崩塌
	 * @default "md"
	 */
	size?: "sm" | "md" | "lg";
}

/**
 * PostCard - 文章卡片（Nexus Spotlight 版）
 *
 * spec：
 * - 全局边缘聚光灯（SpotlightCard）冷光跟随鼠标揭示材质边界
 * - 支持 sm/md/lg 三种高度，虚拟列表混排不崩塌
 * - 封面懒加载 + hover 图片放大（transform 不引起 reflow）
 * - 标签最多 3 个，相对时间
 *
 * 仍消费现有 Post 类型（features/posts/model），不动数据层。
 */
const PostCard = ({ post, size = "md" }: PostCardProps) => {
	const coverH = size === "lg" ? "h-56" : size === "sm" ? "h-32" : "h-44";

	return (
		<SpotlightCard className="group flex flex-col">
			<div className="relative">
				{post.cover_image ? (
					<Link
						to="/blog/$slug"
						params={{ slug: post.slug }}
						onClick={() => markSharedSource("cover", post.slug, BLOG_SCOPE)}
						className="block overflow-hidden"
					>
						<SharedElement name="cover" id={post.slug}>
							<CroppedImage
								src={post.cover_image}
								width={800}
								alt={post.title}
								loading="lazy"
								className={`w-full ${coverH}`}
								imgClassName="transition-transform duration-500 group-hover:scale-105 rounded-t-xl"
							/>
						</SharedElement>
					</Link>
				) : (
					<Link
						to="/blog/$slug"
						params={{ slug: post.slug }}
						className="block overflow-hidden"
					>
						<div
							className={`flex w-full ${coverH} items-center justify-center bg-muted`}
						>
							<ImageOff className="size-6 text-muted-foreground/50" />
						</div>
					</Link>
				)}
				{post.is_featured && (
					<Tag icon={<Star {...iconProps(12)} />} className="absolute top-2 left-2 z-10">
						精选
					</Tag>
				)}
			</div>

			<div className="flex flex-col p-5">
				{post.tags.length > 0 ? (
					<div className="mb-2 flex flex-wrap gap-1.5">
						{post.tags.slice(0, 3).map((tag) => (
							<span
								key={tag}
								className="rounded-full border border-edge-hairline bg-muted/50 px-2 py-0.5 font-mono text-[10px] text-muted-foreground"
							>
								{tag}
							</span>
						))}
					</div>
				) : null}

				<h3 className="mb-2 line-clamp-2 text-lg font-semibold leading-snug">
					<Link
						to="/blog/$slug"
						params={{ slug: post.slug }}
						className="transition-colors hover:text-primary"
					>
						{post.title}
					</Link>
				</h3>

				<p className="mb-4 line-clamp-2 text-sm text-muted-foreground">{post.excerpt}</p>

				<div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground">
					<div className="flex items-center gap-1.5">
						{post.author ? (
							<AvatarGroup
								items={[post.author, ...(post.collaborators ?? [])].map(
									toAvatarItem,
								)}
								size={24}
							/>
						) : null}
						{post.author ? getDisplayName(post.author) : null}
					</div>
					<time suppressHydrationWarning>
						{formatRelativeTime(new Date(post.published_at))}
					</time>
				</div>
			</div>
		</SpotlightCard>
	);
};

export default PostCard;
