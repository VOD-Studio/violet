/** 视口的这个高度算作正在读的地方。 */
export const READING_LINE = 0.36;
/** 刚越过一条标题又退回一点时不马上换节，像素。 */
const HYSTERESIS = 18;

export interface ReadingPosition {
	/** 正在读第几条标题，还没读到第一条时是 -1。 */
	index: number;
	/** 这一节读了几成，0 到 1。 */
	fraction: number;
}

/**
 * 按滚动位置算出正在读哪一节。
 *
 * @param y - 正在读的地方相对正文上沿的位置
 * @param tops - 各条标题相对正文上沿的位置，从上到下
 * @param height - 正文高度
 * @param previous - 上一次的结果，用来避免在边界上来回跳
 * @param held - 读者刚点的那一条；水位在它这一节里走，不因为标题离得近就跳到下一条
 */
export function readingAt(
	y: number,
	tops: readonly number[],
	height: number,
	previous: number,
	held: number | null = null,
): ReadingPosition {
	let index = -1;
	while (index + 1 < tops.length && tops[index + 1] < y) index++;
	if (index === previous - 1 && y > tops[previous] - HYSTERESIS) index = previous;
	if (held !== null) index = held;
	const from = index < 0 ? 0 : tops[index];
	const to = tops[index + 1] ?? height;
	return { index, fraction: Math.min(1, Math.max(0, (y - from) / Math.max(1, to - from))) };
}
