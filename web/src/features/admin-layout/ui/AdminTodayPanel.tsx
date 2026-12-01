import type { AdminNavigationSummary } from "@entities/admin-stats/model/navigation";
import type { AdminPostListItem } from "@entities/post/api/admin-list";
import { usePublicationWeek } from "@entities/post/api/publication-week";
import { formatDateTime } from "@shared/lib/date";
import { Link } from "@tanstack/react-router";
import { ListHighlight, ListHighlightItem, ScrollArea } from "@violet/ui";
import { AdminPanelAction } from "./AdminPanelAction";

/** 概览指标按授权裁剪；没有文章查看权限时不读取发布日程。 */
interface TodayProps {
	permissions: readonly string[];
	/** 请求未完成或失败时保持未知值；不把未知待办显示为零。 */
	summary?: AdminNavigationSummary;
	onNavigate?: () => void;
}

const number = new Intl.NumberFormat("zh-CN");
const row = "flex min-h-10 items-center justify-between gap-2 rounded-lg px-2.5 text-sm";
const link = `${row} focus-visible:outline-2 focus-visible:outline-ring`;

function TodayMetrics({
	summary,
	permissions,
	onNavigate,
	scheduled,
	next,
}: TodayProps & {
	scheduled?: number;
	next?: AdminPostListItem;
}) {
	const can = (code: string) => permissions.includes("*") || permissions.includes(code);
	const pending = summary?.pending;
	const values = [pending?.interaction, pending?.content].filter(
		(n): n is number => n !== undefined,
	);
	const total = values.length ? values.reduce((sum, n) => sum + n, 0) : undefined;
	const queues = [
		{ path: "/admin/comments", canView: can("comment:view") },
		{ path: "/admin/friend-links", canView: can("friendlink:view") },
		{ path: "/admin/subscriptions", canView: can("subscription:manage") },
	];
	const queue =
		queues.find((item) => item.canView && (summary?.counts[item.path] ?? 0) > 0) ??
		queues.find((item) => item.canView);
	const metrics = [
		{ label: "今日浏览", value: summary?.counts.today_views, to: "/admin" },
		{ label: "待处理", value: total, to: queue?.path },
		...(can("post:view")
			? [
					{
						label: "本周定时发布",
						value: scheduled,
						to: "/admin/posts",
						search: { status: "scheduled" },
					},
				]
			: []),
		{
			label: "接口延迟",
			value: summary?.latencyMs,
			unit: " ms",
			to: can("system:view") || can("system:manage") ? "/admin/system" : undefined,
		},
	];
	return (
		<>
			<ScrollArea aria-label="今天的指标" className="min-h-0 shrink px-1.5" tabIndex={-1}>
				<ListHighlight>
					<div className="admin-panel-links">
						{metrics.map(({ label, value, to, unit, search }) => {
							const content = (
								<>
									<span>{label}</span>
									<strong className="text-base tabular-nums">
										{value === undefined
											? "—"
											: `${number.format(value)}${unit ?? ""}`}
									</strong>
								</>
							);
							return (
								<ListHighlightItem key={label} data-disabled={to ? undefined : ""}>
									{to ? (
										<Link
											to={to}
											search={search}
											onClick={onNavigate}
											className={link}
										>
											{content}
										</Link>
									) : (
										<div className={row}>{content}</div>
									)}
								</ListHighlightItem>
							);
						})}
					</div>
				</ListHighlight>
			</ScrollArea>
			{can("post:view") ? (
				<AdminPanelAction
					to="/admin/posts"
					search={{ status: "scheduled" }}
					label="查看日程"
					caption={next ? "本周下一篇定时" : "发布日程"}
					detail={
						next &&
						`${next.title} · ${formatDateTime(next.scheduled_at, "short-minute")}`
					}
					onNavigate={onNavigate}
				/>
			) : (
				<AdminPanelAction
					to={queue?.path ?? "/admin"}
					label={queue ? "查看待办" : "打开概览"}
					onNavigate={onNavigate}
				/>
			)}
		</>
	);
}

function TodayWithSchedule(props: TodayProps) {
	const { query } = usePublicationWeek();
	const week = query.isError ? undefined : query.data;
	return <TodayMetrics {...props} scheduled={week?.pagination.total} next={week?.data[0]} />;
}

/** 无文章读权限时不挂排期观察者，也不会请求受保护的草稿或排期。 */
export function AdminTodayPanel(props: TodayProps) {
	return props.permissions.includes("*") || props.permissions.includes("post:view") ? (
		<TodayWithSchedule {...props} />
	) : (
		<TodayMetrics {...props} />
	);
}
