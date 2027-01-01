import { usePublishedGalleryFeed, usePublishedGallerySummary } from "@entities/gallery/api/queries";
import { GalleryAlbumContent } from "@entities/gallery/ui/GalleryAlbumContent";
import { GALLERY_SCOPE, markSharedSource } from "@shared/lib/view-transition";
import { LakeHead, LakeNotice, LakePage, LakeRetry, Shimmer } from "@shared/ui/lake-page";
import { Link } from "@tanstack/react-router";
import { WaterButton } from "@violet/ui";
import styles from "./Gallery.module.css";

export const PUBLISHED_GALLERY_PAGE_LIMIT = 12;

/** 图集：每一本是一叠漂在水上的照片，最新的一本最大。 */
export function GalleryBrowsePage() {
	const feed = usePublishedGalleryFeed(PUBLISHED_GALLERY_PAGE_LIMIT);
	const summary = usePublishedGallerySummary();

	return (
		<LakePage>
			<LakeHead title="图集" detail={<Count summary={summary} />} />
			{feed.isLoading ? (
				<div role="status" aria-busy="true" aria-label="正在载入相册">
					<div className={styles.albums}>
						{Array.from({ length: 5 }, (_, index) => (
							<li key={index} className="list-none">
								<Shimmer className={index ? "aspect-4/3" : "aspect-16/10"} />
							</li>
						))}
					</div>
				</div>
			) : feed.isError ? (
				<LakeRetry title="图集没加载出来" onRetry={() => void feed.refetch()} />
			) : feed.galleries.length === 0 ? (
				<LakeNotice title="还没有图集" description="拍了好看的会放在这里。" />
			) : (
				<>
					<ul className={styles.albums}>
						{feed.galleries.map((gallery, index) => (
							<li key={gallery.id}>
								<Link
									to="/galleries/$slug"
									params={{ slug: gallery.slug }}
									aria-label={`查看相册：${gallery.title}`}
									className={styles.album}
									onClick={() =>
										markSharedSource("cover", gallery.slug, GALLERY_SCOPE)
									}
								>
									<GalleryAlbumContent
										gallery={gallery}
										featured={index === 0}
										index={index}
									/>
								</Link>
							</li>
						))}
					</ul>
					{feed.hasMore && (
						<div className={styles.more}>
							{feed.loadMoreFailed && <p role="alert">后面的没加载出来。</p>}
							<WaterButton
								variant="soft"
								loading={feed.loadingMore}
								onClick={feed.loadMore}
							>
								{feed.loadMoreFailed ? "再试一次" : "再看一些"}
							</WaterButton>
						</div>
					)}
				</>
			)}
		</LakePage>
	);
}

function Count({ summary }: { summary: ReturnType<typeof usePublishedGallerySummary> }) {
	if (summary.data) {
		const { album_count, image_count } = summary.data;
		return album_count > 0 ? `${album_count} 个相册，${image_count} 张` : "";
	}
	if (!summary.isError) return "";
	return (
		<>
			总数没加载出来{" "}
			<button
				type="button"
				className="cursor-pointer rounded-md text-link focus-visible:outline-2 focus-visible:outline-ring"
				onClick={() => void summary.refetch()}
			>
				再取一次
			</button>
		</>
	);
}
