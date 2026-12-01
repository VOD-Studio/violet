import type { AdminNavigationSummary } from "@entities/admin-stats/model/navigation";
import type { AdminNavEntry, AdminNavSection } from "../model/navigation";

export interface SectionAction {
	label: string;
	to: string;
	detail?: string;
}

function firstLink(entries: readonly AdminNavEntry[]): AdminNavEntry | undefined {
	for (const entry of entries) {
		if (entry.to) return entry;
		const child = entry.children && firstLink(entry.children);
		if (child) return child;
	}
}

/** 快捷操作必须能在当前权限下完成；只读账号回到浏览入口，不显示编辑承诺。 */
export function sectionAction(
	section: AdminNavSection,
	permissions: readonly string[],
	summary?: AdminNavigationSummary,
): SectionAction | undefined {
	const can = (permission: string) =>
		permissions.includes("*") || permissions.includes(permission);
	switch (section.id) {
		case "content":
			if (summary?.draft && can("post:view")) {
				return {
					label: "继续草稿",
					to: `/admin/posts/${summary.draft.id}`,
					detail: summary.draft.title,
				};
			}
			if (can("post:create")) return { label: "写文章", to: "/admin/posts/new" };
			break;
		case "interaction":
			if (can("comment:view")) {
				return {
					label: can("comment:approve") ? "审核评论" : "查看待审评论",
					to: "/admin/comments",
				};
			}
			if (can("friendlink:view")) {
				return {
					label: can("friendlink:manage") ? "审核友链" : "查看友链",
					to: "/admin/friend-links",
				};
			}
			break;
		case "resources":
			if (can("media:view")) {
				return {
					label: can("media:upload") || can("media:delete") ? "整理素材" : "浏览素材",
					to: "/admin/media",
				};
			}
			break;
		case "management":
			if (can("system:view") || can("system:manage"))
				return { label: "系统面板", to: "/admin/system" };
			break;
	}
	const first = firstLink(section.entries);
	return first?.to ? { label: `打开${first.label}`, to: first.to } : undefined;
}
