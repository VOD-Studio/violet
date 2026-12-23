import { locale } from "../shared/format.ts";

export interface Zone {
	value: string;
	label: string;
	group: string;
	/** 只用于查找的别名 */
	also?: string;
}

const ALSO: Record<string, string> = { "Asia/Shanghai": "上海 北京" };

let named: Zone[] | undefined;

const part = (zone: string, style: "longGeneric" | "longOffset") =>
	new Intl.DateTimeFormat(locale, { timeZone: zone, timeZoneName: style }).formatToParts().find((p) => p.type === "timeZoneName")
		?.value ?? "";

/** 全部时区，按时差从西到东分组，浏览器所在的时区排在最前。读取几百个名称要一两百毫秒，结果会留着 */
export function zones(): Zone[] {
	if (named) return named;
	const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
	const words = (offset: string) => `${offset[0]}${Number(offset.slice(1, 3))}`;
	const all = [...new Set([here, ...Intl.supportedValuesOf("timeZone"), "UTC"])].map((value) => {
		const offset = part(value, "longOffset").replace("GMT", "") || "+00:00";
		const [hours = "0", minutes = "0"] = offset.slice(1).split(":");
		const name = part(value, "longGeneric");
		return {
			value,
			label: name.startsWith("GMT") ? value : `${value}　${name}`,
			group: `UTC${offset}`,
			also: `${ALSO[value] ?? ""} ${words(offset)}`,
			at: (offset.startsWith("-") ? -1 : 1) * (Number(hours) * 60 + Number(minutes)),
		};
	});
	named = all
		.toSorted((a, b) => Number(b.value === here) - Number(a.value === here) || a.at - b.at || a.value.localeCompare(b.value))
		.map(({ at: _, ...zone }) =>
			zone.value === here ? { ...zone, also: `${zone.also} ${zone.group}`, group: "你所在的时区" } : zone,
		);
	return named;
}
