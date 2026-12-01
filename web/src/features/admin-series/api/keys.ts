import { adminSeriesRootKey } from "@entities/series/api/admin-keys";
import type { AdminSeriesListQuery } from "../model/types";

export const adminSeriesKeys = {
	all: adminSeriesRootKey,
	lists: () => [...adminSeriesKeys.all, "list"] as const,
	list: (query: AdminSeriesListQuery) => [...adminSeriesKeys.lists(), query] as const,
	details: () => [...adminSeriesKeys.all, "detail"] as const,
	detail: (id: string) => [...adminSeriesKeys.details(), id] as const,
};
