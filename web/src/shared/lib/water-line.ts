/** 一条细光：沿途的点和每一点的半宽。 */
export type Streak = [x: number, y: number, width: number][];

export const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
export const round = (value: number) => Math.round(value * 100) / 100;

/** 沿着一串点按宽度往两边撑开，两头收尖。 */
export function taper(points: Streak, scale = 1): string {
	if (points.length < 2) return "";
	let there = "";
	let back = "";
	points.forEach(([x, y, width], index) => {
		const before = points[Math.max(0, index - 1)];
		const after = points[Math.min(points.length - 1, index + 1)];
		const dx = after[0] - before[0];
		const dy = after[1] - before[1];
		const length = Math.hypot(dx, dy) || 1;
		const nx = (-dy / length) * width * scale;
		const ny = (dx / length) * width * scale;
		there += `${index ? "L" : "M"}${round(x + nx)} ${round(y + ny)}`;
		back = `L${round(x - nx)} ${round(y - ny)}${back}`;
	});
	return `${there}${back}Z`;
}
