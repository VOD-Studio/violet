import { useSettings } from "@features/settings/api/queries";

/** 页脚要写的站点信息；没填的为 undefined，本地域名不显示。 */
export function useSiteInfo() {
	const { data } = useSettings();
	const text = (value: string | undefined) => value?.trim() || undefined;
	const name = text(data?.site_name);
	const domain = data?.site_url?.replace(/^https?:\/\//, "").replace(/\/$/, "");
	return {
		siteName: !name || name === "My Blog" || name === "Blog" ? "Violet" : name,
		tagline: text(data?.tagline),
		domain:
			domain && !domain.includes("localhost") && !domain.includes("127.0.0.1")
				? domain
				: undefined,
		icpNumber: text(data?.icp_number),
		policeBeian: text(data?.police_beian),
		copyright: text(data?.footer_text)?.replace(/My Blog/g, "Violet"),
		rssHref: data?.social_rss || undefined,
		githubHref: data?.github_username
			? `https://github.com/${data.github_username}`
			: undefined,
	};
}
