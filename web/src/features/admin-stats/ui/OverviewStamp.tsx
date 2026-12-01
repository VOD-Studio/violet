import { formatDate, formatTime } from "@shared/lib/date";
import { useOverview } from "../api/queries";

/** 与正文共享同一份快照；日期取站点日界，更新时间取成功请求而非本地打开时间。 */
export function OverviewStamp({
	userId,
	permissions,
}: {
	userId: string;
	permissions: readonly string[];
}) {
	const { data, dataUpdatedAt } = useOverview(userId, permissions);
	if (!data) return null;
	return (
		<span className="hidden truncate text-xs text-muted-foreground lg:inline">
			<time dateTime={data.today}>{formatDate(data.today, "weekday-date")}</time> ·{" "}
			{formatTime(dataUpdatedAt)} 更新
		</span>
	);
}
