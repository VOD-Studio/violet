import { apiGetPaged } from "@shared/api/request";
import type { PagedResponse } from "@shared/api/types";
import { queryOptions } from "@tanstack/react-query";
import type { Publication, PublicationQuery } from "../model/types";

/** 按发布时间从新到旧读取一页发布记录。 */
export function fetchPublications(query: PublicationQuery): Promise<PagedResponse<Publication>> {
	return apiGetPaged<Publication>("/publications", { params: query });
}

export const publicationsQueryOptions = (query: PublicationQuery) =>
	queryOptions({
		queryKey: ["publications", query] as const,
		queryFn: () => fetchPublications(query),
		staleTime: 60_000,
	});
