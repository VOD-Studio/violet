/** 一万以上写成「18.6 万」，下面的照写。 */
export function compactCount(value: number): string {
	if (value < 10_000) return value.toLocaleString("zh-CN");
	const tens = Math.round(value / 1000) / 10;
	return `${tens.toLocaleString("zh-CN")} 万`;
}
