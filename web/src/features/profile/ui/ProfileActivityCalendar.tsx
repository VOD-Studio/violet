import { useState } from "react";
import type { PublicProfile } from "../model/public-profile";
import styles from "./PublicProfile.module.css";

const WEEK = 7;
const STEPS: Record<string, number> = {
	ArrowLeft: -WEEK,
	ArrowRight: WEEK,
	ArrowUp: -1,
	ArrowDown: 1,
};

/** 一天做了多少，分成没有、一点、不少、很多四档。 */
function level(count: number) {
	if (count === 0) return 0;
	if (count < 3) return 1;
	return count < 6 ? 2 : 3;
}

function sayDay({ date, count }: { date: string; count: number }) {
	const [, month, day] = date.split("-").map(Number);
	return `${month} 月 ${day} 日，${count ? `${count} 次` : "没有留下什么"}`;
}

/** 最近半年，一天一道水纹，做得多就长一点。方向键按天或按周走，旁边一句说这一天。 */
export function ProfileActivityCalendar({ activity }: { activity: PublicProfile["activity"] }) {
	const { days, total } = activity;
	const last = days.length - 1;
	const [stop, setStop] = useState(last);
	const [shown, setShown] = useState<number | null>(null);
	const day = shown === null ? undefined : days[shown];
	const active = days.filter(({ count }) => count > 0).length;
	const summary = total ? `${active} 天留下过东西，一共 ${total} 次` : "还没有留下什么";

	return (
		<section aria-labelledby="profile-activity" className={styles.activity}>
			<div className={styles.activityHead}>
				<h2 id="profile-activity">最近半年</h2>
				<p role="status">{day ? sayDay(day) : summary}</p>
			</div>
			<ul
				aria-label="每天留下多少，用方向键移动"
				className={styles.calendar}
				onPointerLeave={() => setShown(null)}
			>
				{days.map((item, index) => {
					const { date, count } = item;
					const month = Number(date.slice(5, 7));
					const fresh =
						index >= WEEK && date.slice(0, 7) !== days[index - WEEK]?.date.slice(0, 7);
					return (
						<li key={date}>
							<button
								type="button"
								tabIndex={index === Math.min(stop, last) ? 0 : -1}
								aria-label={sayDay(item)}
								data-level={level(count)}
								onPointerEnter={() => setShown(index)}
								onFocus={() => {
									setStop(index);
									setShown(index);
								}}
								onBlur={() => setShown(null)}
								onClick={() => setShown(index)}
								onKeyDown={(event) => {
									const step = STEPS[event.key];
									let next = step === undefined ? undefined : index + step;
									if (event.key === "Home") next = 0;
									if (event.key === "End") next = last;
									if (next === undefined) return;
									event.preventDefault();
									event.currentTarget
										.closest("ul")
										?.querySelectorAll("button")
										[Math.max(0, Math.min(last, next))]?.focus();
								}}
							/>
							{index % WEEK === 0 && (fresh || index === 0) && (
								<span aria-hidden="true">{month} 月</span>
							)}
						</li>
					);
				})}
			</ul>
		</section>
	);
}
