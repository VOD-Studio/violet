const HEIGHT = 92;
const CALM = 66;
/** 一次提交掀起的水有多宽，分钟。 */
const SPREAD = 34;
const DAY = 1440;
const SLOT = 30;
const STEP = 8;

/**
 * 一天的水位：提交多的钟点水面高。画在 1440 × 92 里，横向一单位是一分钟。
 *
 * @param slots - 一天 48 个半小时各有多少次提交
 * @param busiest - 一起展示的日子里最多的一天有多少次，用来定同一把尺子
 */
export function commitTide(slots: readonly number[], busiest: number): string {
	const level = (minute: number) => {
		let sum = 0;
		for (const [index, count] of slots.entries()) {
			const away = (minute - (index + 0.5) * SLOT) / SPREAD;
			if (count > 0 && Math.abs(away) < 3) sum += count * Math.exp(-away * away);
		}
		const rise = 48 * (1 - Math.exp((-sum * 2.1) / (6 + busiest * 0.09)));
		return CALM - rise + 1.3 * Math.sin(minute / 31);
	};
	let line = "";
	for (let minute = 0; minute <= DAY; minute += STEP) {
		line += `L${minute} ${level(minute).toFixed(1)}`;
	}
	return `M0 ${HEIGHT}${line}V${HEIGHT}Z`;
}
