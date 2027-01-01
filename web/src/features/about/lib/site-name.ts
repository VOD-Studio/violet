/** 没改过的默认站名（Blog、My Blog）写进文章里不像名字，换成 Violet。 */
export function aboutSiteName(value: string): string {
	const name = value.trim();
	return !name || /^(my\s+)?blog$/i.test(name) ? "Violet" : name;
}
