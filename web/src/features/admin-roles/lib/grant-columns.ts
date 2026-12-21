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

function grantRow(key: string, name: string, actions: PermissionDTO[]): GrantRow {
	const cells = Object.fromEntries(GRANT_COLUMNS.map((c) => [c.key, []])) as unknown as Record<
		GrantColumn,
		PermissionDTO[]
	>;
	for (const action of actions) cells[columnOf(action.code as string)].push(action);
	return { key, name, cells, codes: actions.map((a) => a.code as string) };
}

/** 根上的节点是不是动作本身：接口会把没有上级（或上级已不存在）的动作放在根上。 */
function isRootAction(node: PermissionDTO): boolean {
	if (!node.code) return false;
	if (node.type) return node.type === "action";
	return (node.children ?? []).length === 0 && node.code.includes(":");
}

/** 权限码的对象部分（冒号前）。 */
function objectOf(code: string): string {
	return code.split(":")[0];
}

/** 菜单对应的对象：取它下面动作的权限码前缀，没有动作时用菜单自己的码。 */
function menuObject(node: PermissionDTO, actions: PermissionDTO[]): string {
	return actions.length > 0 ? objectOf(actions[0].code as string) : (node.code ?? "");
}

/**
 * 权限树（菜单 → 动作）转成授权表的行：一行一个对象，按列放它的动作。
 * 没有上级的动作先并进同对象的菜单行；找不到菜单时按对象合成行，一个动作时用它自己的名字。
 */
export function buildGrantRows(menus: PermissionDTO[]): GrantRow[] {
	const groups: { key: string; name: string; object: string; actions: PermissionDTO[] }[] = [];
	const byObject = new Map<string, (typeof groups)[number]>();
	const orphans: PermissionDTO[] = [];
	for (const node of menus) {
		if (isRootAction(node)) {
			orphans.push(node);
			continue;
		}
		const actions = (node.children ?? []).filter((a) => a.code);
		const group = {
			key: String(node.id ?? node.code),
			name: node.name || node.code || "",
			object: menuObject(node, actions),
			actions,
		};
		groups.push(group);
		if (group.object && !byObject.has(group.object)) byObject.set(group.object, group);
	}
	const synthesized = new Map<string, PermissionDTO[]>();
	for (const action of orphans) {
		const object = objectOf(action.code as string);
		const menu = byObject.get(object);
		if (menu) menu.actions.push(action);
		else synthesized.set(object, [...(synthesized.get(object) ?? []), action]);
	}
	const rows = groups
		.filter((g) => g.actions.length > 0)
		.map((g) => grantRow(g.key, g.name, g.actions));
	for (const [object, actions] of synthesized) {
		const name = actions.length === 1 ? actions[0].name || object : object;
		rows.push(grantRow(`root:${object}`, name, actions));
	}
	return rows;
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
