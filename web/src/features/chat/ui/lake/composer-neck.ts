/** 输入栏高度的一半，输入栏两端和右端的圆钮都是这个半径。 */
export const COMPOSER_RADIUS = 27;
/** 相连时输入栏右边让出多少，和分开后让出多少，像素。 */
const JOINED_INSET = 50;
const SPLIT_INSET = 63;
/** 分开到这个程度时水颈断开。 */
const BREAK_AT = 0.62;
const NECK = 20;

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** 输入栏右边让出的宽度，`split` 从 0（相连）到 1（分开）。 */
export function composerInset(split: number) {
	return JOINED_INSET + (SPLIT_INSET - JOINED_INSET) * clamp(split);
}

/**
 * 输入栏右端与圆钮之间的水颈。
 *
 * @param split - 0 为相连，1 为分开；断开后返回空路径
 * @param width - 画布宽度，圆钮贴着它的右边
 */
export function composerNeck(split: number, width: number) {
	const half = NECK * (1 - clamp(split) / BREAK_AT);
	if (half <= 0) return "";
	const r = COMPOSER_RADIUS;
	const right = width - r;
	const left = width - composerInset(split) - r;
	const reach = (right - left) / 2;
	// 上下各有一个与两边都相切的圆，水颈的边就是它朝里的那段弧
	const bend = (reach ** 2 + half ** 2 - r ** 2) / (2 * (r - half));
	const dx = (reach * r) / (r + bend);
	const dy = ((half + bend) * r) / (r + bend);
	const n = (value: number) => Math.round(value * 100) / 100;
	const arc = `A${n(bend)} ${n(bend)} 0 0 0`;
	return `M${n(left + dx)} ${n(r - dy)}${arc} ${n(right - dx)} ${n(r - dy)}V${n(r + dy)}${arc} ${n(left + dx)} ${n(r + dy)}Z`;
}

/**
 * 消息飞出去时输入栏上沿鼓起的一块。
 *
 * @param height - 鼓多高，回弹时可为负，此时不画
 * @param at - 鼓在离左边多远的地方
 * @param width - 输入栏的宽度
 */
export function composerBump(height: number, at: number, width: number) {
	if (height < 0.3) return "";
	const from = COMPOSER_RADIUS;
	const to = width - COMPOSER_RADIUS;
	const center = Math.min(to - 60, Math.max(from + 60, at));
	const n = (value: number) => Math.round(value * 100) / 100;
	let edge = "";
	for (let step = -20; step <= 20; step++) {
		const x = center + step * 7;
		if (x > from && x < to) edge += `L${n(x)} ${n(-height * Math.exp(-((step / 7.2) ** 2)))}`;
	}
	return `M${from} 2${edge}L${n(to)} 2Z`;
}
