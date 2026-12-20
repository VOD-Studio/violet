import type { PageQuery } from "@shared/api/types";

/** 图集状态。 */
export type GalleryStatus = "draft" | "published" | "modified" | "unpublished";

/** 管理端图集列表投影。 */
export interface GallerySummary {
	id: string;
	author_id: string;
	/** 作者可读名（display_name 优先，缺省 username）；用户不存在时为空串。 */
	author_name: string;
	title: string;
	summary: string;
	location: string;
	status: GalleryStatus;
	slug: string | null;
	published_at: string | null;
	version: number;
	item_count: number;
	/** 工作稿首图缩略图；空册为空串。仅管理列表填充，详情接口可能省略。 */
	cover_thumbnail?: string;
	created_at: string;
	updated_at: string;
}

/** 工作稿中的单张图片投影。 */
export interface GalleryItem {
	file_id: string;
	/** 服务端归一化后的零基顺序。保存时不回传。 */
	position: number;
	url: string;
	thumbnail: string;
	mime_type: string;
	width: number;
	height: number;
	asset_alt_text: string;
	caption: string;
	alt_text_override: string;
}

/** 管理端图集工作稿详情。 */
export interface GalleryDetail extends GallerySummary {
	items: GalleryItem[];
}

/** 公开与否：public 当前有公开版本（已发布、有未发布修改），private 没有（工作稿、已撤回）。 */
export type GalleryVisibility = "public" | "private";

/** 管理端列表分页参数。author 精确匹配用户名，status 取图集状态，visibility 按公开与否。 */
export interface GalleryListQuery extends PageQuery {
	author?: string;
	status?: GalleryStatus;
	visibility?: GalleryVisibility;
}

/** 公开图集中的单张图片。 */
export interface PublishedGalleryItem {
	file_id: string;
	position: number;
	thumbnail: string;
	url: string;
	width: number;
	height: number;
	alt_text: string;
	caption: string;
}

/** 公开图集投影。 */
export interface PublishedGallery {
	id: string;
	slug: string;
	title: string;
	summary: string;
	location: string;
	published_at: string;
	items: PublishedGalleryItem[];
}

/** 全部当前已发布相册与图片项总数，与分页无关。 */
export interface PublishedGallerySummary {
	album_count: number;
	image_count: number;
}

/** 公开图集游标分页参数。 */
export interface PublishedGalleryListQuery {
	cursor?: string;
	limit?: number;
}
