import type { CSSProperties } from "react";
import type { BubbleTheme } from "../model/appearance";
import { BUBBLE_BY_ID } from "../model/appearance-catalog";

type Rgb = readonly [number, number, number];

const WHITE = "#ffffff";
const BLACK = "#000000";

const parse = (hex: string): Rgb => [
	Number.parseInt(hex.slice(1, 3), 16),
	Number.parseInt(hex.slice(3, 5), 16),
	Number.parseInt(hex.slice(5, 7), 16),
];

const isDark = (hex: string) => {
	const [red, green, blue] = parse(hex);
	return red * 0.3 + green * 0.59 + blue * 0.11 < 127.5;
};

/** 从 `from` 往 `to` 混多少，`amount` 为 0 到 1。 */
function mix(from: string, to: string, amount: number) {
	const target = parse(to);
	return `#${parse(from)
		.map((value, index) =>
			Math.round(value + (target[index] - value) * amount)
				.toString(16)
				.padStart(2, "0"),
		)
		.join("")}`;
}

function tint({ fill, ink }: Required<Pick<BubbleTheme, "fill" | "ink">>, mine: boolean) {
	const dark = isDark(fill);
	const soft = mix(ink, fill, 0.28);
	if (mine) {
		return {
			"--lake-mine-from": mix(fill, WHITE, 0.1),
			"--lake-mine-to": mix(fill, dark ? BLACK : ink, dark ? 0.16 : 0.03),
			"--lake-mine-ink": ink,
			"--lake-mine-ink-soft": soft,
			"--lake-mine-soft": dark ? "#ffffff24" : mix(fill, ink, 0.08),
		};
	}
	const accent = dark ? "#8fd6ea" : "#0b6c8c";
	const inner = mix(fill, dark ? WHITE : ink, dark ? 0.13 : 0.07);
	const edge = mix(fill, dark ? WHITE : ink, 0.16);
	return {
		"--lake-bubble": fill,
		"--lake-bubble-soft": inner,
		"--lake-soft": inner,
		"--lake-soft-strong": edge,
		"--lake-ink": ink,
		"--lake-ink-soft": soft,
		"--lake-deep": accent,
		"--lake-name-0": dark ? "#6ccbe4" : "#0b6c8c",
		"--lake-name-1": dark ? "#9bd08c" : "#3c7038",
		"--lake-name-2": dark ? "#ffa583" : "#ad461f",
		"--lake-name-3": dark ? "#ebc46b" : "#7e5a08",
		// 这些在 .chat-lake 上已经算成了颜色，改上面的变量传不到它们
		"--foreground": ink,
		"--card": fill,
		"--card-foreground": ink,
		"--muted": inner,
		"--muted-foreground": soft,
		"--secondary": inner,
		"--secondary-foreground": ink,
		"--accent": inner,
		"--accent-foreground": ink,
		"--selected": edge,
		"--selected-foreground": accent,
		"--primary": accent,
		"--primary-foreground": fill,
		"--primary-text": accent,
		"--link": accent,
		"--link-hover": accent,
		"--progress": accent,
		"--decoration": accent,
		"--border": edge,
		"--ring": accent,
	};
}

const cache = new Map<string, CSSProperties>();

/**
 * 把一块水换成所选气泡的颜色，字、链接和里面的小卡片一起换。
 *
 * @returns 默认的湖水和不认识的主题返回 undefined，跟着深浅色走
 */
export function bubbleTint(themeID: string, mine: boolean): CSSProperties | undefined {
	const theme = BUBBLE_BY_ID.get(themeID);
	if (!theme?.fill || !theme.ink) return undefined;
	const key = `${themeID}/${mine}`;
	let style = cache.get(key);
	if (!style) {
		style = tint({ fill: theme.fill, ink: theme.ink }, mine) as CSSProperties;
		cache.set(key, style);
	}
	return style;
}
