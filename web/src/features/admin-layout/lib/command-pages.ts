import type { AdminNavEntry, AdminNavSection } from "../model/navigation";

type Destination = { label: string; to: string };

function addEntries(destinations: Destination[], entries: readonly AdminNavEntry[]) {
	for (const entry of entries) {
		if (entry.to) destinations.push({ label: entry.label, to: entry.to });
		if (entry.children) addEntries(destinations, entry.children);
	}
}

/** 仅摊平侧栏已经授权的叶栏目，既不生成带占位 ID 的链接，也不单独维护权限表。 */
export function adminCommandPages(sections: readonly AdminNavSection[]): Destination[] {
	const destinations: Destination[] = [{ label: "后台概览", to: "/admin" }];
	for (const section of sections) addEntries(destinations, section.entries);
	return destinations;
}
