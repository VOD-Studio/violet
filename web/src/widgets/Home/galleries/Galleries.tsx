import type { PublishedGallery } from "@entities/gallery/model/types";
import type { PagedResponse } from "@shared/api/types";
import { contentImageUrl } from "@shared/lib/image-url";
import { ImagePreview, useImagePreview } from "@shared/ui/image-preview";
import type { UseQueryResult } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Skeleton, WaterButton } from "@violet/ui";
import { type CSSProperties, type MouseEvent, useRef, useState } from "react";
import { LoadFailed } from "../ui/LoadFailed";
import styles from "./Galleries.module.css";
import { useDragScroll } from "./use-drag-scroll";

/** 几张照片高低错开。 */
const HEIGHTS = [1, 0.82, 0.94, 0.86, 0.9];

/** 漂在水上的几本图集，点开直接看里面的照片。一本都没有时整块不出现。 */
export function Galleries({
	galleries,
}: {
	galleries: UseQueryResult<PagedResponse<PublishedGallery>>;
}) {
	const shown = galleries.data?.data.filter((gallery) => gallery.items.length > 0);
	if (shown?.length === 0) return null;
	return (
		<section
			aria-labelledby="home-galleries"
			className={styles.galleries}
			aria-busy={!shown && !galleries.isError}
		>
			<div className={styles.bar}>
				<h2 id="home-galleries" className={styles.heading}>
					图集
				</h2>
				<WaterButton asChild variant="soft">
					<Link to="/galleries">全部图集</Link>
				</WaterButton>
			</div>
			{shown ? (
				<Strip galleries={shown} />
			) : galleries.isError ? (
				<div className={styles.bar}>
					<LoadFailed
						what="图集"
						retrying={galleries.isFetching}
						onRetry={() => void galleries.refetch()}
					/>
				</div>
			) : (
				<div className={styles.strip}>
					{HEIGHTS.map((height) => (
						<Skeleton
							key={height}
							className={styles.photo}
							style={{ "--height": height, "--aspect": 1.5 } as CSSProperties}
						/>
					))}
				</div>
			)}
		</section>
	);
}

function Strip({ galleries }: { galleries: PublishedGallery[] }) {
	const ref = useRef<HTMLUListElement>(null);
	const preview = useImagePreview();
	const [alts, setAlts] = useState<string[]>([]);
	useDragScroll(ref);

	const view = (event: MouseEvent<HTMLElement>, { items }: PublishedGallery) => {
		// 新标签页打开这类点击照常去图集页
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		setAlts(items.map((item) => item.alt_text || item.caption));
		preview.openPreview(
			items.map((item) => item.url),
			0,
			event.currentTarget.querySelector("img") ?? undefined,
			items.map((item) => item.thumbnail),
		);
	};

	return (
		<>
			<ul ref={ref} className={styles.strip}>
				{galleries.map((gallery, index) => {
					const [cover] = gallery.items;
					return (
						<li
							key={gallery.id}
							className={styles.photo}
							style={
								{
									"--height": HEIGHTS[index % HEIGHTS.length],
									"--aspect": cover.width / cover.height || 1.5,
									"--delay": `${index * -1.7}s`,
								} as CSSProperties
							}
						>
							<Link
								to="/galleries/$slug"
								params={{ slug: gallery.slug }}
								className={styles.link}
								onClick={(event) => view(event, gallery)}
							>
								<img
									src={contentImageUrl(cover.url, { width: 960 })}
									alt=""
									loading="lazy"
									draggable={false}
								/>
								<span className={styles.label}>{gallery.title}</span>
							</Link>
						</li>
					);
				})}
			</ul>
			<ImagePreview
				open={preview.open}
				images={preview.images}
				alts={alts}
				thumbnails={preview.thumbnails}
				currentIndex={preview.currentIndex}
				triggerElement={preview.triggerElement}
				wheelAction="zoom"
				className="site-lake"
				onClose={preview.closePreview}
				onIndexChange={preview.setCurrentIndex}
			/>
		</>
	);
}
