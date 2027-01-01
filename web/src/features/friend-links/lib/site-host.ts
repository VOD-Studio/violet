function parse(value: string): URL | null {
	try {
		return new URL(value);
	} catch {
		return null;
	}
}

/** 完整的 http(s) 地址，域名里至少有一个点。 */
export function isSiteUrl(value: string): boolean {
	const url = parse(value);
	return url !== null && /^https?:$/.test(url.protocol) && url.hostname.includes(".");
}

/** 地址里的域名；还没写完整时原样去掉协议头。 */
export function siteHost(value: string): string {
	return parse(value)?.hostname || value.replace(/^https?:\/\//, "");
}
