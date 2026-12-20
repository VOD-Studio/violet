import { Link } from "@tanstack/react-router";
import { Skeleton } from "@violet/ui";
import { SCHEDULE_REFRESH_MS, useAdminAnnouncements } from "../api/queries";
import type { AnnouncementDTO, AnnouncementType } from "../model/types";

/** 预览只取前台此刻生效的公告；超过一页的情况在实际站点里也不会全部同时露出。 */
const PREVIEW_LIMIT = 100;

const SEVERITY_DOT: Record<AnnouncementType, string> = {
	info: "bg-decoration",
	success: "bg-success",
	warning: "bg-warning",
	error: "bg-destructive",
};

/**
 * 「前台现在显示」：按展示位置分组列出进行中的公告。
 *
 * 独立查询 state=live，不随下方页签切换；横幅在设备上可关闭且多条轮换，
 * 因此只说明出现的位置，不声称每位访客此刻看到同一条。
 */
export function AnnouncementLivePreview() {
	const { data, isLoading } = useAdminAnnouncements(
		{ state: "live", page: 1, limit: PREVIEW_LIMIT },
		// 开着页面跨过某条公告的开始或结束时间后，预览按间隔刷新，不停在旧状态。
		{ refetchInterval: SCHEDULE_REFRESH_MS },
	);
	const live = data?.data ?? [];
	// 进行中的公告超过一页时，前台照样全部显示；这里如实说出没列出的条数，不假装只有这些。
	const hidden = Math.max(0, (data?.pagination?.total ?? live.length) - live.length);
	const banners = live.filter((a) => a.display === "banner");
	const home = live.filter((a) => a.display !== "banner");

	return (
		<section
			aria-label="前台现在显示"
			className="flex flex-wrap items-start gap-x-4 gap-y-2 rounded-xl bg-muted px-5 py-3.5"
		>
			<h2 className="shrink-0 pt-1.5 text-sm text-muted-foreground">前台现在显示</h2>
			{isLoading ? (
				<Skeleton className="h-8 w-72 rounded-full" />
			) : live.length === 0 ? (
				<p className="pt-1.5 text-sm text-muted-foreground">没有进行中的公告</p>
			) : (
				<div className="flex min-w-0 flex-1 flex-col gap-2">
					{banners.length > 0 ? (
						<PreviewGroup
							label={
								banners.length > 1
									? `全站顶部横幅 · ${banners.length} 条轮换`
									: "全站顶部横幅"
							}
							hint="访客关闭后在该设备上不再出现"
							items={banners}
						/>
					) : null}
					{home.length > 0 ? <PreviewGroup label="首页公告区" items={home} /> : null}
					{hidden > 0 ? (
						<p className="text-xs text-muted-foreground">
							另有 {hidden} 条进行中的公告未在此列出，可在「进行中」页签查看全部
						</p>
					) : null}
				</div>
			)}
		</section>
	);
}

/** 一个展示位置下的公告行。 */
function PreviewGroup({
	label,
	hint,
	items,
}: {
	label: string;
	hint?: string;
	items: AnnouncementDTO[];
}) {
	return (
		<div className="flex min-w-0 flex-wrap items-center gap-2">
			<span className="text-xs text-muted-foreground" title={hint}>
				{label}
			</span>
			{items.map((a) => (
				<span
					key={a.id}
					className="inline-flex min-w-0 max-w-full items-center gap-2.5 rounded-full bg-card px-3.5 py-1.5 text-sm shadow-xs"
				>
					<span
						aria-hidden="true"
						className={`size-1.5 shrink-0 rounded-full ${SEVERITY_DOT[a.severity]}`}
					/>
					<span className="min-w-0 break-words">{a.title}</span>
					<Link
						to={a.display === "article" ? "/announcements/$id" : "/"}
						params={a.display === "article" ? { id: String(a.id) } : undefined}
						target="_blank"
						rel="noreferrer"
						aria-label={`在前台查看：${a.title}`}
						className="shrink-0 rounded-sm text-link underline-offset-4 hover:text-link-hover hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
					>
						查看
					</Link>
				</span>
			))}
		</div>
	);
}
