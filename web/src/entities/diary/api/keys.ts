import type { DiaryListQuery } from "../model/types";

export const diaryKeys = {
	all: ["diaries"] as const,
	lists: () => [...diaryKeys.all, "list"] as const,
	list: (query: DiaryListQuery) =>
		[
			...diaryKeys.lists(),
			{
				cursor: query.cursor ?? "",
				limit: query.limit ?? 20,
				year: query.year ?? 0,
				month: query.month ?? 0,
				mood: query.mood ?? "",
			},
		] as const,
	details: () => [...diaryKeys.all, "detail"] as const,
	detail: (id: string) => [...diaryKeys.details(), id] as const,
};
