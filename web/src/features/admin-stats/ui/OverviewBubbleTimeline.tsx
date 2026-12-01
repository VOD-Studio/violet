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
	{ field: "views", label: "浏览", unit: "次浏览", min: 8, growth: 22 },
	{ field: "comments", label: "评论", unit: "条评论", min: 5, growth: 15 },
	{ field: "published", label: "发布", unit: "项发布", min: 8, growth: 12 },
] as const;

function daySeries(days: OverviewDay[]) {
	return rows.map((row, rowIndex) => {
		const maximum = Math.max(1, ...days.map((day) => day[row.field] ?? 0));
		const points = days.map((day, column) => {
			const value = day[row.field];
			if (value === undefined) return null;
			const size = value ? row.min + Math.sqrt(value / maximum) * row.growth : row.min;
			const x = ((column + 0.5) * 100) / days.length;
			return {
				id: `${row.field}-${day.date}`,
				field: row.field,
				day,
				column,
				value,
				valueLabel: `${formatOverviewNumber(value)} ${row.unit}`,
				dateLabel: formatDate(day.date, "long-month-day"),
				x,
				top: rowIndex * 48 + 24 - size / 2 - 8,
				style: {
					"--bubble-size": `${size}px`,
					"--bubble-delay": `${380 + rowIndex * 100 + column * (days.length === 30 ? 22 : 60)}ms`,
				} as CSSProperties,
			};
		});
		return { ...row, points };
	});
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

/** 每行一个 Tab 停靠点；方向键逐日移动，触摸或点击也能固定当日读数及发布来源。 */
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
				(best, point) => (point && (!best || point.value > best.value) ? point : best),
				series[0].points[0],
			),
		[series],
	);
	const viewport = useRef<HTMLDivElement>(null);
	const peakX = peak?.x;
	useLayoutEffect(() => {
		const element = viewport.current;
		if (peakX === undefined || !element || element.scrollWidth <= element.clientWidth) return;
		// 窄屏默认读数也要在视野内；只定位时间轴，不滚动整个后台页面。
		element.scrollLeft = (element.scrollWidth * peakX) / 100 - element.clientWidth / 2;
	}, [peakX]);
	const active = points.find((point) => point.id === (hovered ?? focused)) ?? peak;
	const publication = active?.field === "published" ? active.day : undefined;
	return (
		<>
			<div
				className="overview-timeline"
				style={{ "--day-count": days.length } as CSSProperties}
			>
				<div className="overview-timeline-labels" aria-hidden="true">
					{rows.map(({ field, label }) => (
						<span key={field}>{label}</span>
					))}
				</div>
				<div ref={viewport} className="overview-timeline-viewport">
					<div className="overview-timeline-canvas">
						<div className="overview-timeline-grid" aria-hidden="true">
							{days.map(({ date }) => (
								<i key={date} data-today={date === today} />
							))}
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
												tabIndex={point.column === active?.column ? 0 : -1}
												data-active={active?.id === point.id}
												data-zero={point.value === 0}
												style={point.style}
												onMouseEnter={() => setHovered(point.id)}
												onMouseLeave={() => setHovered(null)}
												onFocus={() => {
													setFocused(point.id);
													setHovered(null);
												}}
												onBlur={() => setFocused(null)}
												onClick={() => setFocused(point.id)}
												onKeyDown={moveAcrossDays}
											>
												<i aria-hidden="true" />
											</button>
										),
									)
								)}
							</div>
						))}
						{active && (
							<div
								className="overview-bubble-tip"
								style={{
									left: `${active.x}%`,
									top: active.top,
									transform: `translate(clamp(-${active.x}cqw, -50%, calc(${100 - active.x}cqw - 100%)), -100%)`,
								}}
							>
								<b>{active.valueLabel}</b>
								<span>
									{publication?.titles[0] && `${publication.titles[0]} · `}
									{active.dateLabel}
								</span>
							</div>
						)}
						<div className="overview-timeline-axis" aria-hidden="true">
							{days.map(
								({ date }, i) =>
									(days.length === 7 || i % 5 === 0 || i === days.length - 1) && (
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
				<span>
					大小：<b>数量</b>
				</span>
				<span>
					行：<b>类型</b>
				</span>
				<span>
					虚线：<b>今天</b>
				</span>
				<span>{totalLabel}</span>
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
