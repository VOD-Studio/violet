import { usePublishedGallery } from "@entities/gallery/api/queries";
import { sortedByPosition } from "@entities/gallery/model/sort";
import type { PublishedGalleryItem } from "@entities/gallery/model/types";
import { galleryFacts } from "@entities/gallery/ui/GalleryAlbumContent";
import { contentImageSources, contentImageUrl } from "@shared/lib/image-url";
import { useSharedElement } from "@shared/lib/view-transition";
import { ImagePreview } from "@shared/ui/image-preview";
import { LakeBack, LakeNotice, LakePage, Shimmer } from "@shared/ui/lake-page";
import { Link } from "@tanstack/react-router";
import { WaterButton } from "@violet/ui";
import { cn } from "cn";
import { type CSSProperties, useState } from "react";
import styles from "./Gallery.module.css";

interface GalleryDetailPageProps {
	slug: string;
}

/** 第一张占满一行，按视口与 DPR 取图；其余的最宽半行左右。后端只缩不放，小图原图直出。 */
const COVER_WIDTHS = [640, 1024, 1600, 2048];

/** 灯箱会话：当前索引与触发按钮（关闭后焦点归还）。 */
interface LightboxState {
	open: boolean;
	index: number;
	trigger: HTMLButtonElement | null;
}

const LIGHTBOX_CLOSED: LightboxState = { open: false, index: 0, trigger: null };

function itemAlt(item: PublishedGalleryItem, index: number, title: string): string {
	// 服务端已按 override → 素材 alt → 「标题 第 n 张」回退保证非空；
	// 客户端兜底只在后端异常返回空串时生效，空串=缺失（|| 而非 ??）
	return item.alt_text || `${title} · 第 ${index + 1} 张`;
}

/** 公开图集详情，按服务端 position 顺序展示完整内容，一行一行排满，点击进入灯箱。 */
export function GalleryDetailPage({ slug }: GalleryDetailPageProps) {
	const { data: gallery, isLoading, isError } = usePublishedGallery(slug);
	const [lightbox, setLightbox] = useState<LightboxState>(LIGHTBOX_CLOSED);
	const cover = useSharedElement({ name: "cover", id: slug });

	if (isLoading) {
		return (
			<LakePage aria-busy="true">
				<LakeBack to="/galleries" label="全部图集" history />
				<Shimmer className="h-14 w-2/5" />
				<Shimmer className="mt-10 aspect-3/2 max-h-[70svh] w-full" />
			</LakePage>
		);
	}

	if (isError || !gallery) {
		return (
			<LakePage>
				<LakeNotice
					title="没有这个图集"
					description="可能还没发布，也可能已经拿掉了。"
					action={
						<WaterButton asChild>
							<Link to="/galleries">看其他图集</Link>
						</WaterButton>
					}
				/>
			</LakePage>
		);
	}

	const items = sortedByPosition(gallery.items);

	return (
		<LakePage>
			<LakeBack to="/galleries" label="全部图集" history />
			<article>
				<header className={styles.head}>
					<h1>{gallery.title}</h1>
					{gallery.summary && <p className={styles.summary}>{gallery.summary}</p>}
					<p className={styles.facts}>{galleryFacts(gallery)}</p>
				</header>

				{items.length === 0 && <LakeNotice title="这一本还是空的" />}
				<ol className={styles.photos}>
					{items.map((item, index) => (
						<li
							key={item.file_id}
							style={{ "--ratio": ratioOf(item) } as CSSProperties}
						>
							<button
								type="button"
								onClick={(event) =>
									setLightbox({
										open: true,
										index,
										trigger: event.currentTarget,
									})
								}
								className={cn(styles.photo, index === 0 && cover.className)}
								style={index === 0 ? cover.style : undefined}
							>
								<picture>
									{index === 0 &&
										contentImageSources(item.url, COVER_WIDTHS, 1200).map(
											(source) => <source key={source.media} {...source} />,
										)}
									<img
										src={contentImageUrl(item.url, {
											width: index === 0 ? 2048 : 1024,
										})}
										alt={itemAlt(item, index, gallery.title)}
										width={item.width > 0 ? item.width : undefined}
										height={item.height > 0 ? item.height : undefined}
										loading={index === 0 ? "eager" : "lazy"}
										fetchPriority={index === 0 ? "high" : "auto"}
										draggable={false}
									/>
								</picture>
							</button>
							{item.caption && <p className={styles.note}>{item.caption}</p>}
						</li>
					))}
				</ol>

				<ImagePreview
					open={lightbox.open}
					wheelAction="zoom"
					className="site-lake"
					onClose={() => setLightbox((state) => ({ ...state, open: false }))}
					images={items.map((item) => item.url)}
					thumbnails={items.map((item) => item.thumbnail || item.url)}
					alts={items.map((item, index) => itemAlt(item, index, gallery.title))}
					currentIndex={lightbox.index}
					onIndexChange={(index) => setLightbox((state) => ({ ...state, index }))}
					triggerElement={lightbox.trigger}
				/>
			</article>
		</LakePage>
	);
}

/** 没记下尺寸的按横图排。 */
function ratioOf({ width, height }: PublishedGalleryItem) {
	return width > 0 && height > 0 ? width / height : 1.5;
}
