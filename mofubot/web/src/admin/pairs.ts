import { lines } from "./ui.tsx";

/** 按行编辑请求头、环境变量这类成对的内容 */
export const pairs = {
	from: (value: Record<string, string>, separator: string) =>
		lines.from(Object.entries(value).map(([k, v]) => `${k}${separator}${v}`)),
	to: (value: string, separator: string) =>
		Object.fromEntries(
			lines.to(value).map((line) => {
				const at = line.indexOf(separator.trim());
				return at < 0 ? [line.trim(), ""] : [line.slice(0, at).trim(), line.slice(at + 1).trim()];
			}),
		),
};

/** 从名称取出能用作标识的部分，最多 20 位，中文名称取不出来时用 fallback 编号 */
export function idFrom(name: string, taken: string[], fallback: string) {
	const base =
		name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "_")
			.replace(/^[^a-z]+/, "")
			.slice(0, 17)
			.replace(/_+$/, "") || fallback;
	for (let i = 1; ; i++) {
		const id = i === 1 ? base : `${base}${i}`;
		if (!taken.includes(id)) return id;
	}
}
