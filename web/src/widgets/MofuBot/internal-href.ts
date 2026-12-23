/** 由其他服务直接响应、不能交给前端路由的路径。 */
const SERVER_PATHS = /^\/(?:api|uploads|mofubot|mcp)(?:\/|$)|\.(?:xml|txt|pdf)$/;

/**
 * 把地址转换为站内路由可用的 href。
 *
 * @returns 站外地址、其他协议或由服务端直接响应的路径返回 null
 */
export function internalHref(address: string, origin: string): string | null {
	let url: URL;
	try {
		url = new URL(address, origin);
	} catch {
		return null;
	}
	if (url.origin !== origin || SERVER_PATHS.test(url.pathname)) return null;
	return url.pathname + url.search + url.hash;
}
