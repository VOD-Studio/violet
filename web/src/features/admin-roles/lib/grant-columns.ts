import type { PermissionDTO } from "@features/admin-permissions/model/types";

/** 授权表的列：常见动作各占一列，其余动作（管理、封禁、刷新等）归到「其他」。 */
export type GrantColumn = "view" | "create" | "update" | "delete" | "publish" | "other";

export const GRANT_COLUMNS: { key: GrantColumn; label: string }[] = [
	{ key: "view", label: "查看" },
	{ key: "create", label: "创建" },
	{ key: "update", label: "编辑" },
	{ key: "delete", label: "删除" },
	{ key: "publish", label: "发布与审核" },
	{ key: "other", label: "其他" },
];

const ACTION_COLUMN: Record<string, GrantColumn> = {
	view: "view",
	create: "create",
	upload: "create",
	update: "update",
	delete: "delete",
	publish: "publish",
	approve: "publish",
	moderate: "publish",
};

/** 按权限码的动作部分（冒号后）归列。 */
export function columnOf(code: string): GrantColumn {
	const action = code.split(":")[1] ?? "";
	return ACTION_COLUMN[action] ?? "other";
}

export interface GrantRow {
	key: string;
	name: string;
	cells: Record<GrantColumn, PermissionDTO[]>;
	codes: string[];
}

/** 权限树（菜单 → 动作）转成授权表的行：一行一个对象，按列放它的动作。 */
export function buildGrantRows(menus: PermissionDTO[]): GrantRow[] {
	return menus.flatMap((menu) => {
		const actions = (menu.children ?? []).filter((a) => a.code);
		if (actions.length === 0) return [];
		const cells = Object.fromEntries(
			GRANT_COLUMNS.map((c) => [c.key, []]),
		) as unknown as Record<GrantColumn, PermissionDTO[]>;
		for (const action of actions) cells[columnOf(action.code as string)].push(action);
		return [
			{
				key: String(menu.id ?? menu.code),
				name: menu.name || menu.code || "",
				cells,
				codes: actions.map((a) => a.code as string),
			},
		];
	});
}

/** 两组权限码相差几项（加上的与去掉的都算）。 */
export function countGrantChanges(saved: string[], draft: string[]): number {
	const a = new Set(saved);
	const b = new Set(draft);
	let n = 0;
	for (const c of a) if (!b.has(c)) n++;
	for (const c of b) if (!a.has(c)) n++;
	return n;
}
