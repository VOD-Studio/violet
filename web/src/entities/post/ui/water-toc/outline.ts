import type { TocItem } from "@shared/hooks/use-toc";

/** 比这更深的标题不再往里缩。 */
const MAX_DEPTH = 2;

/** 目录里的一条，`depth` 按实际的父子关系算，跳级时不留空档。 */
export interface OutlineRow extends TocItem {
	/** 在全部标题里的序号。 */
	index: number;
	depth: number;
}

/** 一个大节和它下面的小标题，小标题按正文顺序平铺。 */
export interface OutlineGroup {
	head: OutlineRow;
	children: OutlineRow[];
}

/** 把标题列表分成一个个大节。 */
export function outlineOf(items: readonly TocItem[]): OutlineGroup[] {
	const groups: OutlineGroup[] = [];
	const parents: TocItem[] = [];
	for (const [index, item] of items.entries()) {
		while (parents.length > 0 && parents[parents.length - 1].level >= item.level) parents.pop();
		const row = { ...item, index, depth: Math.min(MAX_DEPTH, parents.length) };
		if (parents.length === 0) groups.push({ head: row, children: [] });
		else groups[groups.length - 1].children.push(row);
		parents.push(item);
	}
	return groups;
}
