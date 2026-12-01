import { useAdminPosts } from "@entities/post/api/admin-list";
import {
	SCHEDULE_PAGE_SIZE,
	scheduledPostWindow,
	usePublicationWeek,
} from "@entities/post/api/publication-week";
import { usePagedQuery } from "@features/admin-shared/ui/data-table";
import { formatDate, formatDateTime } from "@shared/lib/date";
import { Link } from "@tanstack/react-router";
import { Button, Pagination, ToggleGroup, ToggleGroupItem } from "@violet/ui";
import { addDays } from "date-fns";
import { useState } from "react";
import { TermPane } from "./TermPane";

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

export function PublicationScheduleTile() {
	const { monday, today, query } = usePublicationWeek();
	const total = query.isError ? undefined : query.data?.pagination.total;
	// 不从截断的第一页推断某天没有安排；选中日期后始终按该日向服务端取数。
	const completeWeek =
		total !== undefined && total <= SCHEDULE_PAGE_SIZE ? query.data?.data : undefined;
	return (
		<TermPane
			tag="~/schedule"
			title="发布日程"
			trailing={
				<span className="text-xs tabular-nums">
					{total === undefined ? "本周" : `本周 ${total} 篇`}
				</span>
			}
		>
			<ScheduleWeek
				key={monday.getTime()}
				monday={monday}
				today={today}
				scheduledDates={completeWeek?.map((p) => formatDate(p.scheduled_at))}
			/>
		</TermPane>
	);
}

interface ScheduleWeekProps {
	monday: Date;
	today: number;
	scheduledDates?: string[];
}

function ScheduleWeek({ monday, today, scheduledDates }: ScheduleWeekProps) {
	const [selection, setSelection] = useState("");
	const start = selection ? addDays(monday, Number(selection)) : monday;
	return (
		<div className="flex flex-col gap-3">
			<ToggleGroup
				type="single"
				aria-label="按本周日期筛选"
				value={selection}
				onValueChange={setSelection}
				className="grid w-full max-w-md grid-cols-7"
			>
				{WEEKDAYS.map((label, index) => {
					const date = addDays(monday, index);
					const hasPosts = scheduledDates?.includes(formatDate(date));
					return (
						<ToggleGroupItem
							key={label}
							value={String(index)}
							aria-label={`${formatDate(date, "weekday-date")}${hasPosts ? "，有发布安排" : ""}`}
							aria-current={date.getTime() === today ? "date" : undefined}
							className="relative h-12 min-w-0 flex-col gap-0 px-0"
						>
							<span className="text-xs">{label}</span>
							<span className="font-medium tabular-nums">{date.getDate()}</span>
							{hasPosts && (
								<span
									aria-hidden
									className="absolute bottom-1 size-1 rounded-full bg-current"
								/>
							)}
						</ToggleGroupItem>
					);
				})}
			</ToggleGroup>
			<ScheduleAgenda key={selection} start={start} days={selection ? 1 : 7} />
			<Link
				to="/admin/posts"
				search={{ status: "scheduled" }}
				className="text-link w-fit text-sm hover:underline"
			>
				查看全部定时文章
			</Link>
		</div>
	);
}

function ScheduleAgenda({ start, days }: { start: Date; days: number }) {
	const { data, isPending, isError, refetch, page, setPage } = usePagedQuery(
		useAdminPosts,
		scheduledPostWindow(start, days),
		{ initialPageSize: SCHEDULE_PAGE_SIZE },
	);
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
				<ul className="divide-y divide-edge-hairline">
					{data.data.map((post) => (
						<li key={post.id}>
							<Link
								to="/admin/posts/$id"
								params={{ id: post.id }}
								className="flex items-baseline justify-between gap-3 rounded-sm py-2 text-sm hover:text-link"
							>
								<span className="min-w-0 truncate">{post.title}</span>
								<time
									dateTime={post.scheduled_at}
									className="shrink-0 text-xs tabular-nums text-muted-foreground"
								>
									{formatDateTime(post.scheduled_at, "short-minute")}
								</time>
							</Link>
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
