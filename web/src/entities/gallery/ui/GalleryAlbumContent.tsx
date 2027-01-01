import { sortedByPosition } from "@entities/gallery/model/sort";
import type { PublishedGallery, PublishedGalleryItem } from "@entities/gallery/model/types";
import { formatDate, SITE_TIME_ZONE } from "@shared/lib/date";
import { contentImageUrl } from "@shared/lib/image-url";
import { useSharedElement } from "@shared/lib/view-transition";
import { cn } from "cn";
import { type CSSProperties, useState } from "react";
import styles from "./GalleryAlbumContent.module.css";
import { photoPose, useFan } from "./use-fan";

/** 一叠最多这么多张。 */
const MAX_PHOTOS = 3;

/** 相册的样子：一叠照片和名字。链接由使用方包在外面。 */
export interface GalleryAlbumContentProps {
	gallery: Pick<PublishedGallery, "title" | "summary" | "location" | "items"> & {
		slug?: string;
		published_at?: string;
	};
	/** 更大，并写出简介；首屏的图优先加载。 */
	featured?: boolean;
	/** 排在第几个，用来错开歪的方向和漂的节奏。 */
	index?: number;
}

interface AlbumPhotoProps {
	item: PublishedGalleryItem;
	eager: boolean;
	/** 在这叠里从上往下数第几张。 */
	layer: number;
	side: number;
	/** 最上面那张飞到相册页第一张的位置；没有页面时为空串。 */
	slug: string;
}

function AlbumPhoto({ item, eager, layer, side, slug }: AlbumPhotoProps) {
	const [failedSource, setFailedSource] = useState("");
	const shared = useSharedElement({ name: "cover", id: layer === 0 ? slug : "" });
	const source = item.url || item.thumbnail;

	return (
		<div
			className={cn(styles.photo, shared.className)}
			style={{
				transform: photoPose(layer, 0, side),
				zIndex: MAX_PHOTOS - layer,
				...shared.style,
			}}
		>
			{failedSource === source ? (
				<span
					className="text-center text-sm text-muted-foreground"
					role="img"
					aria-label={item.alt_text}
				>
					这张图打不开
				</span>
			) : (
				<img
					src={contentImageUrl(source, { width: eager ? 1600 : 1024 })}
					alt={item.alt_text}
					width={item.width > 0 ? item.width : undefined}
					height={item.height > 0 ? item.height : undefined}
					loading={eager ? "eager" : "lazy"}
					fetchPriority={eager ? "high" : "auto"}
					draggable={false}
					onError={() => setFailedSource(source)}
				/>
			)}
		</div>
	);
}

/** 相册封面取前三张不同的图叠在一起，指到时散开；不提供逐图交互。 */
export function GalleryAlbumContent({
	gallery,
	featured = false,
	index = 0,
}: GalleryAlbumContentProps) {
	const side = index % 2 ? -1 : 1;
	const stackRef = useFan(side);
	const seen = new Set<string>();
	const photos = sortedByPosition(gallery.items)
		.filter((item) => {
			const source = item.url || item.thumbnail;
			if (!source || seen.has(source)) return false;
			seen.add(source);
			return true;
		})
		.slice(0, MAX_PHOTOS);

	return (
		<div
			className={styles.album}
			data-featured={featured || undefined}
			style={{ "--drift": `${(index % 3) * -2.7}s` } as CSSProperties}
		>
			{photos.length > 0 && (
				<div ref={stackRef} className={styles.stack}>
					{photos.map((item, layer) => (
						<AlbumPhoto
							key={item.file_id}
							item={item}
							eager={featured && layer === 0}
							layer={layer}
							side={side}
							slug={gallery.slug ?? ""}
						/>
					))}
				</div>
			)}
			<div className={styles.caption}>
				<h2 className={styles.title}>{gallery.title}</h2>
				{featured && gallery.summary && <p className={styles.summary}>{gallery.summary}</p>}
				<p className={styles.meta}>{galleryFacts(gallery)}</p>
			</div>
		</div>
	);
}

/** 张数、年月和地点连成的一句。 */
export function galleryFacts({
	items,
	published_at,
	location,
}: Pick<GalleryAlbumContentProps["gallery"], "items" | "published_at" | "location">) {
	const [year, month] = formatDate(published_at, "iso-date", "", SITE_TIME_ZONE).split("-");
	return [
		items.length > 0 ? `${items.length} 张` : "还没有放图",
		month && `${year} 年 ${Number(month)} 月`,
		location,
	]
		.filter(Boolean)
		.join("，");
}
