import { useHydrated } from "@tanstack/react-router";
import {
	type CSSProperties,
	type KeyboardEvent,
	type PointerEvent,
	useMemo,
	useRef,
	useState,
} from "react";
import { TIDE_SIZE, tidePath, tidePoints, undertowPath } from "../lib/tide";
import {
	type GrowthPeriod,
	type GrowthWeek,
	growthDate,
	growthNumber,
	growthShortDay,
	growthWeekLabel,
} from "../model/growth";
import styles from "./About.module.css";

/**
 * 每周提交多少次画成水位，水里的圈是那一周发的版。
 *
 * @remarks 位置全用百分比，不量宽度，关闭脚本也能看；每一周是一个按钮，左右键换周，
 * 鼠标经过和手指横划也能换。
 */
export function GrowthTide({ period }: { period: GrowthPeriod }) {
	const { weeks, today, maxCommitCount } = period;
	const hydrated = useHydrated();
	const [selected, setSelected] = useState(weeks.length - 1);
	const targets = useRef<(HTMLButtonElement | null)[]>([]);
	const points = useMemo(
		() =>
			tidePoints(
				weeks.map((week) => week.commitCount),
				maxCommitCount,
			),
		[weeks, maxCommitCount],
	);
	const index = Math.min(selected, weeks.length - 1);
	const active = weeks[index];
	const at = points[index];
	if (!active || !at) return null;

	const handleKey = (event: KeyboardEvent<HTMLButtonElement>) => {
		const from = targets.current.indexOf(event.currentTarget);
		const to = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: weeks.length - 1 }[
			event.key
		];
		if (to === undefined) return;
		event.preventDefault();
		const next = Math.max(0, Math.min(weeks.length - 1, to));
		setSelected(next);
		targets.current[next]?.focus();
	};
	const handleMove = (event: PointerEvent<HTMLFieldSetElement>) => {
		const box = event.currentTarget.getBoundingClientRect();
		const column = Math.floor(((event.clientX - box.left) / box.width) * weeks.length);
		if (column >= 0 && column < weeks.length) setSelected(column);
	};

	return (
		<div className={styles.tide}>
			<div className={styles.water}>
				<div className={styles.field}>
					<Layer className={styles.back} path={tidePath(points)} />
					<Layer className={styles.front} path={tidePath(points)} />
					<Layer className={styles.deep} path={undertowPath(points)} />
					{weeks.map((week, i) => (
						<WeekMarks
							key={week.start}
							week={week}
							previous={weeks[i - 1]}
							left={points[i].x / 10}
							top={points[i].y / 10}
							lane={i % 3}
						/>
					))}
					<div
						aria-hidden="true"
						className={styles.pointer}
						style={{ transform: `translate(${at.x / 10}%, ${at.y / 10}%)` }}
					>
						<i />
					</div>
					<fieldset
						aria-label="选择一周"
						className={styles.weeks}
						style={{ "--weeks": weeks.length } as CSSProperties}
						onPointerMove={handleMove}
					>
						{weeks.map((week, i) => (
							<button
								key={week.start}
								ref={(node) => {
									targets.current[i] = node;
								}}
								type="button"
								disabled={!hydrated}
								tabIndex={i === index ? 0 : -1}
								aria-label={`${growthWeekLabel(week, today)}：${summary(week)}`}
								aria-pressed={i === index}
								onClick={() => setSelected(i)}
								onKeyDown={handleKey}
							/>
						))}
					</fieldset>
				</div>
			</div>
			<div
				className={styles.noteRail}
				data-side={at.x > TIDE_SIZE * 0.6 ? "left" : "right"}
				style={
					{
						"--x": `${at.x / 10}%`,
						"--y": `${Math.min(at.y, 440) / 10}%`,
					} as CSSProperties
				}
			>
				<section aria-label="所选周进展" className={styles.note}>
					<WeekNote week={active} today={today} />
				</section>
			</div>
		</div>
	);
}

function Layer({ className, path }: { className: string; path: string }) {
	return (
		<svg
			aria-hidden="true"
			viewBox={`0 0 ${TIDE_SIZE} ${TIDE_SIZE}`}
			preserveAspectRatio="none"
			className={className}
		>
			<path d={path} />
		</svg>
	);
}

interface WeekMarksProps {
	week: GrowthWeek;
	previous?: GrowthWeek;
	left: number;
	top: number;
	/** 相邻几周的圈错开一点，不排成一条线。 */
	lane: number;
}

/** 一周在水里的记号：发过版就有一个圈，发得越多圈越大；新的月份在底下写出来。 */
function WeekMarks({ week, previous, left, top, lane }: WeekMarksProps) {
	const month = growthDate(week.start).getUTCMonth();
	const count = week.releases.length;
	return (
		<>
			{count > 0 && (
				<span
					aria-hidden="true"
					className={styles.ring}
					style={
						{
							left: `${left}%`,
							top: `calc(${top}% + ${30 + lane * 5}px)`,
							"--size": `${(7 + Math.sqrt(count) * 4.6).toFixed(1)}px`,
						} as CSSProperties
					}
				/>
			)}
			{previous && growthDate(previous.start).getUTCMonth() !== month && (
				<span aria-hidden="true" className={styles.month} style={{ left: `${left}%` }}>
					{month + 1} 月
				</span>
			)}
		</>
	);
}

function WeekNote({ week, today }: { week: GrowthWeek; today: number }) {
	const end = Math.min(week.start + 6, today);
	const count = week.releases.length;
	const latest = week.releases[0];
	return (
		<>
			<small>
				{growthShortDay(week.start, today)}
				{end > week.start && `到 ${growthShortDay(end, today)}`}
			</small>
			<b aria-live="polite">
				{week.commitCount > 0
					? `${growthNumber(week.commitCount)} 次提交`
					: "这一周没有提交"}
			</b>
			<span>
				{latest ? (
					<>
						{count > 1 ? `发了 ${growthNumber(count)} 版，最后一版是 ` : "发了 "}
						<a href={latest.url}>{latest.tag}</a>
					</>
				) : (
					"没有发版"
				)}
			</span>
		</>
	);
}

function summary(week: GrowthWeek) {
	return `${growthNumber(week.commitCount)} 次提交，${growthNumber(week.releases.length)} 次发布`;
}
