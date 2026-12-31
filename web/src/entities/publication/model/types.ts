export type PublicationKind = "article" | "note" | "gallery";

/** 文章、手记和图集混排的一条发布记录。 */
export interface Publication {
	/** 类型与来源 UUID 组成的稳定标识。 */
	id: string;
	kind: PublicationKind;
	/** 文章和图集为 slug，手记为 UUID。 */
	route_key: string;
	title: string;
	/** RFC3339 发布时间。 */
	published_at: string;
	/** 仅文章可能为 true。 */
	featured: boolean;
}

export interface PublicationQuery {
	cursor?: string;
	/** 最多 100。 */
	limit?: number;
	/** 发布时间的 RFC3339 半开区间。 */
	from?: string;
	to?: string;
	/** 省略时不限类型。 */
	kind?: PublicationKind;
	featured?: boolean;
}
