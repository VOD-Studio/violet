/**
 * 平台名称写进中文句子时的样子，西文名称两侧留空格，中文名称不留。
 *
 * @example onPlatform("Telegram") // " Telegram "
 */
export const onPlatform = (name: string) =>
	`${/^[\x21-\x7e]/.test(name) ? " " : ""}${name}${/[\x21-\x7e]$/.test(name) ? " " : ""}`;
