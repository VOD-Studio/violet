import { formatDate } from "@shared/lib/date";
import {
	type CSSProperties,
	type KeyboardEvent,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { formatOverviewNumber } from "../lib/metrics";
import type { OverviewDay } from "../model/overview";

const rows = [
	{ field: "views", label: "浏览", unit: "次浏览" },
	{ field: "comments", label: "评论", unit: "条评论" },
	{ field: "published", label: "发布", unit: "项发布" },
] as const;

function daySeries(days: OverviewDay[]) {
	return rows.map((row, rowIndex) => {
		const maximum = Math.max(0, ...days.map((day) => day[row.field] ?? 0));
		const points = days.map((day, column) => {
			const value = day[row.field];
			if (value === undefined) return null;
			return {
				id: `${row.field}-${day.date}`,
				field: row.field,
				day,
				column,
				value,
				valueLabel: `${formatOverviewNumber(value)} ${row.unit}`,
				dateLabel: formatDate(day.date, "long-month-day"),
				style: {
					"--bubble-ratio": maximum ? Math.sqrt(value / maximum) : 0,
					"--bubble-delay": `${380 + rowIndex * 100 + column * (days.length === 30 ? 22 : 60)}ms`,
				} as CSSProperties,
			};
		});
		return { ...row, points, empty: points.every((point) => point?.value === 0) };
	});
}

function isDateTick(index: number, count: number) {
	return count <= 7 || index % 5 === 0 || index === count - 1;
}

function moveAcrossDays(event: KeyboardEvent<HTMLButtonElement>) {
	const { currentTarget, key } = event;
	if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
	const buttons = currentTarget.parentElement?.querySelectorAll("button");
	if (!buttons?.length) return;
	const index = Array.prototype.indexOf.call(buttons, currentTarget) as number;
	const next =
		key === "Home"
			? 0
			: key === "End"
				? buttons.length - 1
				: index + (key === "ArrowLeft" ? -1 : 1);
	event.preventDefault();
	buttons[Math.max(0, Math.min(buttons.length - 1, next))].focus();
}

/**
 * 在同一行内按数量比较气泡面积，零值只保留可操作的日期单元。
 * @remarks 每行一个 Tab 停靠点；悬停、聚焦或点按在图下读取当天数值，不遮挡相邻日期。
 */
export function OverviewBubbleTimeline({
	days,
	today,
	totalLabel,
}: {
	days: OverviewDay[];
	today: string;
	totalLabel: string;
}) {
	const series = useMemo(() => daySeries(days), [days]);
	const [hovered, setHovered] = useState<string | null>(null);
	const [focused, setFocused] = useState<string | null>(null);
	const points = useMemo(
		() => series.flatMap((row) => row.points.filter((point) => point !== null)),
		[series],
	);
	const peak = useMemo(
		() =>
			series[0].points.reduce(
				(best, point) => (point && point.value > (best?.value ?? 0) ? point : best),
				null,
			),
		[series],
	);
	const viewport = useRef<HTMLDivElement>(null);
	const initialColumn = peak?.column ?? days.length - 1;
	useLayoutEffect(() => {
		const element = viewport.current;
		if (!element || days.length === 0 || element.scrollWidth <= element.clientWidth) return;
		// 只在时间轴内定位概览读数；全零时从最近一天开始，不把首个零值当作峰值。
		element.scrollLeft =
			((initialColumn + 0.5) * element.scrollWidth) / days.length - element.clientWidth / 2;
	}, [initialColumn, days.length]);
	const active = points.find((point) => point.id === (hovered ?? focused));
	const readout = active ?? peak;
	const tabColumn = active?.column ?? initialColumn;
	const publication = active?.field === "published" ? active.day : undefined;
	return (
		<>
			<div
				className="overview-timeline"
				style={{ "--day-count": days.length } as CSSProperties}
			>
				<div className="overview-timeline-labels" aria-hidden="true">
					{series.map((row) => (
						<div key={row.field}>
							<span>{row.label}</span>
							{row.empty && <small>暂无{row.label}</small>}
						</div>
					))}
				</div>
				<div
					ref={viewport}
					className="overview-timeline-viewport"
					onPointerLeave={() => setHovered(null)}
					onBlur={(event) => {
						if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null);
					}}
				>
					<div className="overview-timeline-canvas">
						<div className="overview-timeline-grid" aria-hidden="true">
							{days.map(({ date }, column) => (
								<i
									key={date}
									data-tick={isDateTick(column, days.length) || undefined}
									data-today={date === today || undefined}
								/>
							))}
							{active && (
								<span
									className="overview-timeline-cursor"
									style={{ transform: `translateX(${active.column * 100}%)` }}
								/>
							)}
						</div>
						{series.map((row) => (
							<div
								className="overview-timeline-row"
								role="group"
								aria-label={`每日${row.label}`}
								key={row.field}
								data-series={row.field}
							>
								{row.points.every((point) => point === null) ? (
									<span className="overview-timeline-denied">
										未获评论查看权限
									</span>
								) : (
									row.points.map((point, index) =>
										point === null ? (
											<span key={days[index].date} />
										) : (
											<button
												key={point.id}
												type="button"
												aria-label={`${point.day.date}，${point.valueLabel}${row.field === "published" && point.day.titles.length ? `，${point.day.titles.join("；")}` : ""}`}
												tabIndex={point.column === tabColumn ? 0 : -1}
												data-active={active?.id === point.id || undefined}
												data-zero={point.value === 0 || undefined}
												style={point.style}
												onPointerEnter={(event) => {
													if (event.pointerType !== "touch")
														setHovered(point.id);
												}}
												onFocus={() => {
													setFocused(point.id);
													setHovered(null);
												}}
												onClick={() => setFocused(point.id)}
												onKeyDown={moveAcrossDays}
											>
												{point.value > 0 && <i aria-hidden="true" />}
											</button>
										),
									)
								)}
							</div>
						))}
						<div className="overview-timeline-axis" aria-hidden="true">
							{days.map(
								({ date }, i) =>
									isDateTick(i, days.length) && (
										<span
											key={date}
											style={{ left: `${((i + 0.5) * 100) / days.length}%` }}
										>
											{date === today
												? "今天"
												: formatDate(date, "dotted-month-day")}
										</span>
									),
							)}
						</div>
					</div>
				</div>
			</div>
			<div className="overview-timeline-key">
				<div className="overview-timeline-reading" role="group" aria-label="时间轴读数">
					{readout ? (
						<>
							{!active && <span>浏览峰值</span>}
							<time dateTime={readout.day.date}>{readout.dateLabel}</time>
							<b>{readout.valueLabel}</b>
						</>
					) : (
						<span>选择日期查看读数</span>
					)}
				</div>
				<span className="overview-timeline-total">{totalLabel}</span>
			</div>
			{publication && publication.published > 0 && (
				<div className="overview-publication-detail" aria-live="polite">
					<b>{active?.dateLabel}公开发布</b>
					<ul>
						{publication.titles.map((title, index) => (
							<li key={`${index}-${title}`}>{title}</li>
						))}
					</ul>
					{publication.published > publication.titles.length && (
						<span>
							另有{" "}
							{formatOverviewNumber(
								publication.published - publication.titles.length,
							)}{" "}
							项发布
						</span>
					)}
				</div>
			)}
		</>
	);
}
