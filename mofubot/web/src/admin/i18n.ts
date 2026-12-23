import { createElement, Fragment, type ReactNode } from "react";
import { setLocale } from "../shared/format.ts";

/** 译文。ui 的键是源码里的中文，server 的键是服务端返回的中文，{0} 是代入的内容 */
export interface Table {
	ui: Record<string, string>;
	server: Record<string, string>;
}

const KEY = "mofubot:language";
export const LANGUAGES = [
	{ value: "zh-CN", label: "中文", short: "中" },
	{ value: "en", label: "English", short: "EN", table: () => import("./locales/en.json") },
	{ value: "ja", label: "日本語", short: "あ", table: () => import("./locales/ja.json") },
] as const;
type Language = (typeof LANGUAGES)[number]["value"];

/** 选过的语言，没选过时跟随浏览器 */
export function language(chosen = localStorage.getItem(KEY), preferred: readonly string[] = navigator.languages): Language {
	for (const tag of [chosen ?? "", ...preferred]) {
		const found = LANGUAGES.find(({ value }) => value.slice(0, 2) === tag.slice(0, 2).toLowerCase());
		if (found) return found.value;
	}
	return "en";
}

/** 界面文字在加载时就确定了语言，换语言要重新打开页面 */
export function switchLanguage(value: string) {
	localStorage.setItem(KEY, value);
	location.reload();
}

const none: Table = { ui: {}, server: {} };
let table = none;
let patterns: { match: RegExp; text: string; size: number }[] = [];

export function use(next: Table) {
	table = next;
	patterns = Object.entries(next.server)
		.filter(([key]) => /\{\d+\}/.test(key))
		.map(([key, text]) => ({
			match: new RegExp(`^${key.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\d+\}/g, "(.+?)")}$`, "s"),
			text,
			size: key.length,
		}))
		.toSorted((a, b) => b.size - a.size); // 越具体的越先匹配
}

export async function load() {
	const code = language();
	document.documentElement.lang = code;
	setLocale(code);
	const found = LANGUAGES.find(({ value }) => value === code);
	if (found && "table" in found) use((await found.table()).default);
}

/** 代入内容。{0|model|models} 按第 0 项是不是 1 选用单数或复数 */
function fill<T>(text: string, args: T[]): (string | T)[] {
	return text.split(/(\{\d+(?:\|[^{}|]*\|[^{}|]*)?\})/).map((part) => {
		const [, at, one, many] = /^\{(\d+)(?:\|([^|]*)\|([^|]*))?\}$/.exec(part) ?? [];
		if (at === undefined) return part;
		const value = args[Number(at)] as T;
		return one === undefined ? value : String(value) === "1" ? one : (many ?? "");
	});
}

export const t = (text: string, ...args: unknown[]) => fill(table.ui[text] ?? text, args).join("");
/** 同上，代入的内容可以是元素 */
export const rich = (text: string, ...args: ReactNode[]) =>
	createElement(Fragment, null, ...fill<ReactNode>(table.ui[text] ?? text, args));

/** 翻译服务端返回的说明和错误。错误常由几段接成，逐段查找，没有译文的保持原样 */
export function served(text: string): string {
	const whole = table.server[text];
	if (whole !== undefined) return whole;
	for (const { match, text: translated } of patterns) {
		const found = match.exec(text);
		if (found) return fill(translated, found.slice(1).map(served)).join("");
	}
	for (const { index, 0: mark } of text.matchAll(/: |：|\n/g)) {
		const head = served(text.slice(0, index));
		if (head !== text.slice(0, index)) return `${head}${mark === "\n" ? mark : ": "}${served(text.slice(index + mark.length))}`;
	}
	return text;
}

/** 翻译一份数据里由服务端写好的说明，names 是这些字段的名称 */
export function servedIn<T>(value: T, names: ReadonlySet<string>, inside = false): T {
	if (typeof value === "string") return (inside ? served(value) : value) as T;
	if (Array.isArray(value)) return value.map((v) => servedIn(v, names, inside)) as T;
	if (value === null || typeof value !== "object") return value;
	return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, servedIn(v, names, inside || names.has(key))])) as T;
}
