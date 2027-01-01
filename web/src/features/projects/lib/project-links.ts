import type { Project, ProjectReleaseSummary } from "@entities/project/model/types";
import { validateUrl } from "@shared/lib/url";

function projectHref(value: string, allowSitePath = false) {
	const href = value.trim();
	if (href.includes("\\")) return undefined;
	for (let index = 0; index < href.length; index++) {
		const code = href.charCodeAt(index);
		if (code < 32 || code === 127) return undefined;
	}
	if (allowSitePath && href.startsWith("/") && !href.startsWith("//")) return href;
	if (!/^https?:\/\/[^/]/i.test(href) || validateUrl(href) !== null) return undefined;
	const { username, password } = new URL(href);
	return username || password ? undefined : href;
}

/** 正式发布在 GitHub 上的页面；地址不是这个版本的发布页时不给。 */
export function releaseHref({ html_url, tag }: ProjectReleaseSummary) {
	const href = projectHref(html_url);
	if (!href) return undefined;
	const { origin, pathname } = new URL(href);
	if (origin !== "https://github.com") return undefined;
	const urlTag = /^\/[^/]+\/[^/]+\/releases\/tag\/(.+)$/.exec(pathname)?.[1];
	if (!urlTag) return undefined;
	try {
		return decodeURIComponent(urlTag) === tag ? href : undefined;
	} catch {
		return undefined;
	}
}

/** 项目的几个去处，不安全或不完整的地址不给。文档和访问地址可以是站内路径。 */
export function projectLinks({ github_url, docs_url, url }: Project) {
	return {
		source: projectHref(github_url),
		docs: projectHref(docs_url, true),
		visit: projectHref(url, true),
	};
}
