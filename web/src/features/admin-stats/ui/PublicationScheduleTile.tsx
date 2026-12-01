import { type AdminPostListItem, useAdminPosts } from "@entities/post/api/admin-list";
import {
	SCHEDULE_PAGE_SIZE,
	scheduledPostWindow,
	usePublicationWeek,
} from "@entities/post/api/publication-week";
import { formatDate, formatTime } from "@shared/lib/date";
import { Link } from "@tanstack/react-router";
import { Button, iconProps, Pagination, ToggleGroup, ToggleGroupItem } from "@violet/ui";
import { addDays, differenceInCalendarDays } from "date-fns";
import { Clock } from "lucide-react";
import { type CSSProperties, useState } from "react";
import "./overview-operations.css";

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

interface ScheduleAccess {
	canEdit?: boolean;
	currentUserId?: string;
}

/** 默认展示本地今天；再次点击已选日可查看本周。编辑权限按文章所有权或全站更新权限判定。 */
export function PublicationScheduleTile(access: ScheduleAccess) {
	const { monday, today, query } = usePublicationWeek();
	const total = query.isError ? undefined : query.data?.pagination.total;
	// 不从截断的第一页推断某天没有安排；选中日期后始终按该日向服务端取数。
	const completeWeek =
		total !== undefined && total <= SCHEDULE_PAGE_SIZE ? query.data?.data : undefined;
	return (
		<article className="overview-card" aria-label="发布日程">
			<header className="overview-card-heading">
				<Clock {...iconProps(16)} />
				<h2>发布日程</h2>
				<span className="overview-card-meta">
					{query.isError ? (
						<Button variant="ghost" size="sm" onClick={() => void query.refetch()}>
							重试本周汇总
						</Button>
					) : total === undefined ? (
						"正在读取本周…"
					) : (
						`本周 ${total} 篇`
					)}
				</span>
			</header>
			<ScheduleWeek
				key={today}
				monday={monday}
				today={today}
				completeWeek={completeWeek}
				{...access}
			/>
		</article>
	);
}

interface ScheduleWeekProps extends ScheduleAccess {
	monday: Date;
	today: number;
	completeWeek?: AdminPostListItem[];
}

function ScheduleWeek({ monday, today, completeWeek, ...access }: ScheduleWeekProps) {
	const [selection, setSelection] = useState(() =>
		String(differenceInCalendarDays(today, monday)),
	);
	const start = selection ? addDays(monday, Number(selection)) : monday;
	return (
		<>
			<ToggleGroup
				type="single"
				variant="bare"
				aria-label="按本周日期筛选"
				value={selection}
				onValueChange={setSelection}
				className="overview-week"
				style={{ "--overview-day-index": selection } as CSSProperties}
			>
				{WEEKDAYS.map((label, index) => {
					const date = addDays(monday, index);
					const day = formatDate(date);
					const isToday = date.getTime() === today;
					const posts = completeWeek?.filter(
						(post) => formatDate(post.scheduled_at) === day,
					);
					return (
						<ToggleGroupItem
							key={label}
							value={String(index)}
							aria-label={`${formatDate(date, "weekday-date")}${isToday ? "，今天" : ""}${posts ? `，${posts.length} 项安排` : ""}`}
							aria-current={isToday ? "date" : undefined}
							className="overview-week-day"
						>
							<span>{isToday ? "今天" : label}</span>
							<b>{date.getDate()}</b>
							<i aria-hidden="true" className="overview-week-dots">
								{posts?.slice(0, 3).map((post) => (
									<i key={post.id} />
								))}
							</i>
						</ToggleGroupItem>
					);
				})}
			</ToggleGroup>
			<ScheduleAgenda key={selection} start={start} days={selection ? 1 : 7} {...access} />
			<Link
				to="/admin/posts"
				search={{ status: "scheduled" }}
				className="overview-schedule-all"
			>
				查看全部定时文章
			</Link>
		</>
	);
}

function ScheduleAgenda({
	start,
	days,
	canEdit,
	currentUserId,
}: ScheduleAccess & { start: Date; days: number }) {
	const [page, setPage] = useState(1);
	const { data, isPending, isError, refetch } = useAdminPosts({
		...scheduledPostWindow(start, days),
		page,
		limit: SCHEDULE_PAGE_SIZE,
	});
	if (isPending)
		return (
			<p role="status" className="text-sm text-muted-foreground">
				正在读取日程…
			</p>
		);
	if (isError)
		return (
			<div role="alert" className="flex items-center gap-2 text-sm">
				发布日程读取失败
				<Button size="sm" variant="ghost" onClick={() => void refetch()}>
					重试
				</Button>
			</div>
		);
	const pageCount = data.pagination.total_pages ?? 0;
	if (page > 1 && page > pageCount) setPage(Math.max(1, pageCount));
	return (
		<>
			{data.data.length === 0 ? (
				<p className="text-sm text-muted-foreground">
					{days === 1 ? "这天没有发布安排" : "本周没有发布安排"}
				</p>
			) : (
				<ul className="overview-agenda">
					{data.data.map((post) => (
						<li key={post.id}>
							{canEdit || (currentUserId && currentUserId === post.author_id) ? (
								<Link
									to="/admin/posts/$id"
									params={{ id: post.id }}
									className="overview-event"
								>
									<EventSummary post={post} week={days === 7} />
								</Link>
							) : (
								<div className="overview-event">
									<EventSummary post={post} week={days === 7} />
								</div>
							)}
						</li>
					))}
				</ul>
			)}
			<Pagination
				aria-label="发布日程分页"
				page={page}
				totalPages={pageCount}
				onPageChange={setPage}
			/>
		</>
	);
}

function EventSummary({ post, week }: { post: AdminPostListItem; week: boolean }) {
	return (
		<>
			<span className="overview-event-tag" aria-hidden="true">
				定
			</span>
			<span className="overview-event-title">{post.title}</span>
			<time dateTime={post.scheduled_at}>
				{week ? `${formatDate(post.scheduled_at, "month-day")} ` : ""}
				{formatTime(post.scheduled_at)}
			</time>
		</>
	);
}
