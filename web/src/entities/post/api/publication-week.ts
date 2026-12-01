import { addDays, startOfDay, startOfWeek } from "date-fns";
import { useEffect, useState } from "react";
import { useAdminPosts } from "./admin-list";

/** 自然日边界取浏览器时区；夏令时切换时，一天不一定是 24 小时。 */
export function scheduledPostWindow(start: Date, days: number) {
	return {
		status: "scheduled",
		scheduled_from: start.toISOString(),
		scheduled_before: addDays(start, days).toISOString(),
	};
}

export const SCHEDULE_PAGE_SIZE = 7;

/** 侧栏与概览共用本周第一页，篇数取整个区间的分页总数。 */
export function usePublicationWeek() {
	const [today, setToday] = useState(() => startOfDay(new Date()).getTime());
	useEffect(() => {
		const timer = window.setTimeout(
			() => setToday(startOfDay(new Date()).getTime()),
			Math.max(0, addDays(today, 1).getTime() - Date.now()),
		);
		return () => window.clearTimeout(timer);
	}, [today]);
	const monday = startOfWeek(today, { weekStartsOn: 1 });
	const query = useAdminPosts({
		...scheduledPostWindow(monday, 7),
		page: 1,
		limit: SCHEDULE_PAGE_SIZE,
	});
	return { today, monday, query };
}
