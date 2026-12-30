import type { EmojiPickerGroup, EmojiPickerItem, EmojiPickerSection } from "./types";

export interface EmojiCell {
	key: string;
	item: EmojiPickerItem;
	row: number;
	column: number;
	columns: number;
}

/** 一段网格连同它的位置；`start` 用来判断打开时第一屏要不要先画出来。 */
export interface EmojiGrid {
	key: string;
	section: EmojiPickerSection;
	cells: readonly EmojiCell[];
	rows: number;
	start: number;
}

export const COLUMNS: Record<EmojiPickerSection["density"], number> = {
	small: 8,
	large: 4,
	text: 3,
};

/** 把所有分组排成一条连续的网格，行号跨组累加，方向键因此能直接走到下一组。 */
export function layoutGroups(groups: readonly EmojiPickerGroup[]): Map<string, EmojiGrid[]> {
	const layout = new Map<string, EmojiGrid[]>();
	let start = 0;
	for (const group of groups) {
		const grids = group.sections.map((section) => {
			const key = JSON.stringify([group.id, section.id]);
			const columns = COLUMNS[section.density];
			const offset = section.action == null ? 0 : 1;
			const rows = Math.ceil((section.items.length + offset) / columns);
			const grid: EmojiGrid = {
				key,
				section,
				rows,
				start,
				cells: section.items.map((item, index) => ({
					key: JSON.stringify([group.id, section.id, item.id]),
					item,
					row: start + Math.floor((index + offset) / columns),
					column: (index + offset) % columns,
					columns,
				})),
			};
			start += rows;
			return grid;
		});
		layout.set(group.id, grids);
	}
	return layout;
}

/** 按名称、别名或分组名找表情；同一张只出现一次。 */
export function searchEmojis(
	groups: readonly EmojiPickerGroup[],
	query: string,
	limit: number,
): EmojiPickerItem[] {
	const needle = query.toLowerCase();
	const found = new Map<string, EmojiPickerItem>();
	for (const group of groups) {
		const inGroup = group.label.toLowerCase().includes(needle);
		for (const section of group.sections) {
			for (const item of section.items) {
				if (found.size >= limit) return [...found.values()];
				const text = [item.name, ...(item.aliases ?? [])].join("\n").toLowerCase();
				if (inGroup || text.includes(needle)) found.set(item.id, item);
			}
		}
	}
	return [...found.values()];
}

/** 方向键、Home 和 End 要去的格子；到头时停在原地。 */
export function nextEmojiCell(cells: readonly EmojiCell[], current: number, key: string): number {
	if (key === "Home") return 0;
	if (key === "End") return cells.length - 1;
	if (key === "ArrowLeft") return Math.max(0, current - 1);
	if (key === "ArrowRight") return Math.min(cells.length - 1, current + 1);
	const cell = cells[current];
	const direction = key === "ArrowUp" ? -1 : 1;
	const rows = cells.filter((candidate) => direction * (candidate.row - cell.row) > 0);
	if (rows.length === 0) return current;
	const row = direction < 0 ? rows[rows.length - 1].row : rows[0].row;
	const target = (cell.column + 0.5) / cell.columns;
	const distance = (candidate: EmojiCell) =>
		Math.abs((candidate.column + 0.5) / candidate.columns - target);
	const nearest = rows
		.filter((candidate) => candidate.row === row)
		.reduce((best, candidate) => (distance(candidate) < distance(best) ? candidate : best));
	return cells.indexOf(nearest);
}
