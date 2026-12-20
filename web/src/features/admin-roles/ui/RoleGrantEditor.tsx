import { useAdminPermissions } from "@features/admin-permissions/api/queries";
import type { PermissionDTO } from "@features/admin-permissions/model/types";
import { Button, Checkbox, iconProps, Spinner } from "@violet/ui";
import { cn } from "cn";
import { Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useEveryRole, useUpdateRolePermissions } from "../api/queries";
import {
	buildGrantRows,
	countGrantChanges,
	GRANT_COLUMNS,
	type GrantColumn,
	type GrantRow,
} from "../lib/grant-columns";
import type { RoleDTO } from "../model/types";

function roleLabel(role: RoleDTO): string {
	return role.description || role.name || String(role.id);
}

function isWildcard(role: RoleDTO): boolean {
	return role.permission_codes?.includes("*") === true;
}

type CheckState = boolean | "indeterminate";

function checkState(codes: string[], granted: Set<string>, all: boolean): CheckState {
	if (all) return true;
	const n = codes.filter((c) => granted.has(c)).length;
	if (n === 0) return false;
	return n === codes.length ? true : "indeterminate";
}

/**
 * 角色与权限：左边是角色清单，右边是选中角色的授权表。
 * 行是对象，列是查看 / 创建 / 编辑 / 删除 / 发布与审核 / 其他；点对象名切换整行，点表头切换整列。
 * 改动先记在本地，各角色分别保存；有改动的角色在清单里带圆点。
 * 拥有通配权限的角色与没有管理权的人只能查看。
 */
export function RoleGrantEditor({
	canManage,
	onCreate,
	onEdit,
	onDelete,
}: {
	canManage: boolean;
	onCreate: () => void;
	onEdit: (role: RoleDTO) => void;
	onDelete: (role: RoleDTO) => void;
}) {
	const roles = useEveryRole();
	const permissions = useAdminPermissions();
	const update = useUpdateRolePermissions();
	const [selectedId, setSelectedId] = useState<number | null>(null);
	const [drafts, setDrafts] = useState<Record<number, string[]>>({});

	const roleList = roles.data ?? [];
	const rows = useMemo(() => buildGrantRows(permissions.data ?? []), [permissions.data]);
	const selected = roleList.find((r) => r.id === selectedId) ?? roleList[0];

	if (roles.isLoading || permissions.isLoading) {
		return (
			<div className="flex justify-center py-10">
				<Spinner aria-label="正在加载角色与权限" />
			</div>
		);
	}
	if (roles.isError || permissions.isError) {
		return (
			<div className="flex flex-col items-center gap-2 py-10 text-sm text-muted-foreground">
				<p>角色与权限加载失败</p>
				<Button
					size="sm"
					variant="outline"
					onClick={() => {
						void roles.refetch();
						void permissions.refetch();
					}}
				>
					重试
				</Button>
			</div>
		);
	}

	const savedOf = (role: RoleDTO) => role.permission_codes ?? [];
	const codesOf = (role: RoleDTO) =>
		(role.id !== undefined ? drafts[role.id] : undefined) ?? savedOf(role);
	const changesOf = (role: RoleDTO) =>
		role.id !== undefined && drafts[role.id]
			? countGrantChanges(savedOf(role), drafts[role.id])
			: 0;

	const wildcard = selected ? isWildcard(selected) : false;
	const locked = !canManage || wildcard;
	const granted = new Set(selected ? codesOf(selected) : []);

	const setCodes = (codes: string[], on: boolean) => {
		if (!selected?.id || locked) return;
		const id = selected.id;
		setDrafts((prev) => {
			const next = new Set(prev[id] ?? savedOf(selected));
			for (const c of codes) {
				if (on) next.add(c);
				else next.delete(c);
			}
			return { ...prev, [id]: Array.from(next) };
		});
	};
	// 整组切换：全部已开就全关，否则全开
	const toggleGroup = (codes: string[]) => {
		if (codes.length === 0) return;
		setCodes(codes, !codes.every((c) => granted.has(c)));
	};
	const columnCodes = (col: GrantColumn) =>
		rows.flatMap((r) => r.cells[col].map((a) => a.code as string));

	const discard = () => {
		if (!selected?.id) return;
		const id = selected.id;
		setDrafts(({ [id]: _, ...rest }) => rest);
	};
	const save = () => {
		if (!selected?.id || !drafts[selected.id]) return;
		const id = selected.id;
		update.mutate(
			{ id, data: { permission_codes: drafts[id] } },
			{ onSuccess: () => setDrafts(({ [id]: _, ...rest }) => rest) },
		);
	};
	const dirtyCount = selected ? changesOf(selected) : 0;

	return (
		<div className="grid min-h-0 gap-6 md:grid-cols-[220px_minmax(0,1fr)]">
			<div className="min-w-0">
				<ul className="flex flex-col gap-1" aria-label="角色">
					{roleList.map((role) => {
						const on = role.id === selected?.id;
						return (
							<li key={role.id}>
								<button
									type="button"
									aria-current={on ? "true" : undefined}
									onClick={() => setSelectedId(role.id ?? null)}
									className={cn(
										"flex w-full flex-col items-start gap-0.5 rounded-lg px-3 py-2 text-left hover:bg-muted",
										on && "bg-muted",
									)}
								>
									<span className="flex items-center gap-2">
										<b className="font-medium">{roleLabel(role)}</b>
										<span className="text-xs text-muted-foreground tabular-nums">
											{role.user_count ?? 0} 人
										</span>
										{changesOf(role) > 0 ? (
											<>
												<i
													aria-hidden="true"
													className="size-1.5 rounded-full bg-primary"
												/>
												<span className="sr-only">有未保存的改动</span>
											</>
										) : null}
									</span>
									{role.description && role.name ? (
										<span className="font-mono text-xs text-muted-foreground">
											{role.name}
										</span>
									) : null}
								</button>
							</li>
						);
					})}
				</ul>
				{canManage ? (
					<Button size="sm" variant="ghost" className="mt-2 ml-1" onClick={onCreate}>
						<Plus {...iconProps(14)} />
						新建角色
					</Button>
				) : null}
			</div>

			{selected ? (
				<div className="min-w-0">
					<div className="mb-3 flex flex-wrap items-center gap-2">
						<h2 className="text-base font-medium">{roleLabel(selected)}</h2>
						{selected.is_builtin ? (
							<span className="text-xs text-muted-foreground">内置角色</span>
						) : null}
						<span className="flex-1" />
						{canManage ? (
							<>
								<Button size="sm" variant="ghost" onClick={() => onEdit(selected)}>
									<Pencil {...iconProps(14)} />
									编辑角色
								</Button>
								<Button
									size="sm"
									variant="ghost"
									className="text-destructive hover:bg-destructive/10 hover:text-destructive"
									disabled={selected.is_builtin}
									title={selected.is_builtin ? "内置角色不可删除" : undefined}
									onClick={() => onDelete(selected)}
								>
									<Trash2 {...iconProps(14)} />
									删除
								</Button>
							</>
						) : null}
					</div>
					{wildcard ? (
						<p className="mb-3 flex items-center gap-1.5 text-sm text-muted-foreground">
							<Lock {...iconProps(14)} aria-hidden="true" />
							{roleLabel(selected)}拥有全部权限，不能修改。
						</p>
					) : !canManage ? (
						<p className="mb-3 flex items-center gap-1.5 text-sm text-muted-foreground">
							<Lock {...iconProps(14)} aria-hidden="true" />
							你可以查看各角色的授权，修改需要角色管理权限。
						</p>
					) : null}

					<div className="overflow-x-auto rounded-xl border border-edge-hairline">
						<table className="w-full border-collapse text-sm">
							<caption className="sr-only">{roleLabel(selected)}的授权</caption>
							<thead>
								<tr className="border-b border-edge-hairline">
									<th scope="col" className="px-3 py-2 text-left font-medium">
										对象
									</th>
									{GRANT_COLUMNS.map((col) => (
										<th
											key={col.key}
											scope="col"
											className="px-2 py-2 text-center font-medium whitespace-nowrap"
										>
											{locked ? (
												col.label
											) : (
												<button
													type="button"
													className="rounded px-1 hover:bg-muted"
													title="点一下整列切换"
													aria-label={`整列：${col.label}`}
													onClick={() =>
														toggleGroup(columnCodes(col.key))
													}
												>
													{col.label}
												</button>
											)}
										</th>
									))}
								</tr>
							</thead>
							<tbody>
								{rows.map((row) => (
									<GrantTableRow
										key={row.key}
										row={row}
										granted={granted}
										all={wildcard}
										locked={locked}
										onToggleRow={() => toggleGroup(row.codes)}
										onSet={setCodes}
									/>
								))}
							</tbody>
						</table>
					</div>
					{!locked ? (
						<p className="mt-2 text-xs text-muted-foreground">
							点对象名切换整行，点表头切换整列。
						</p>
					) : null}
					{!locked && dirtyCount > 0 ? (
						<div className="sticky bottom-0 mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-edge-hairline bg-card px-4 py-2 shadow-sm">
							<span className="text-sm">
								「{roleLabel(selected)}」有 {dirtyCount} 项权限改动
							</span>
							<span className="flex-1" />
							<Button
								size="sm"
								variant="ghost"
								onClick={discard}
								disabled={update.isPending}
							>
								放弃
							</Button>
							<Button size="sm" onClick={save} loading={update.isPending}>
								保存
							</Button>
						</div>
					) : null}
				</div>
			) : (
				<p className="py-10 text-center text-sm text-muted-foreground">还没有角色</p>
			)}
		</div>
	);
}

function GrantTableRow({
	row,
	granted,
	all,
	locked,
	onToggleRow,
	onSet,
}: {
	row: GrantRow;
	granted: Set<string>;
	all: boolean;
	locked: boolean;
	onToggleRow: () => void;
	onSet: (codes: string[], on: boolean) => void;
}) {
	return (
		<tr className="border-t border-edge-hairline first:border-t-0">
			<th scope="row" className="px-3 py-1.5 text-left font-normal whitespace-nowrap">
				{locked ? (
					row.name
				) : (
					<button
						type="button"
						className="rounded px-1 -mx-1 hover:bg-muted"
						title="点一下整行切换"
						onClick={onToggleRow}
					>
						{row.name}
					</button>
				)}
			</th>
			{GRANT_COLUMNS.map((col) => {
				const actions = row.cells[col.key];
				if (actions.length === 0) {
					return (
						<td
							key={col.key}
							className="px-2 py-1.5 text-center text-muted-foreground/50"
						>
							—
						</td>
					);
				}
				if (col.key === "other") {
					return (
						<td key={col.key} className="px-2 py-1.5">
							<div className="flex flex-col gap-1">
								{actions.map((a) => (
									<GrantCheck
										key={a.code}
										actions={[a]}
										label={a.name || (a.code as string)}
										visibleLabel
										granted={granted}
										all={all}
										locked={locked}
										onSet={onSet}
									/>
								))}
							</div>
						</td>
					);
				}
				return (
					<td key={col.key} className="px-2 py-1.5 text-center">
						<GrantCheck
							actions={actions}
							label={`${row.name}${col.label}`}
							granted={granted}
							all={all}
							locked={locked}
							onSet={onSet}
						/>
					</td>
				);
			})}
		</tr>
	);
}

function GrantCheck({
	actions,
	label,
	visibleLabel,
	granted,
	all,
	locked,
	onSet,
}: {
	actions: PermissionDTO[];
	label: string;
	visibleLabel?: boolean;
	granted: Set<string>;
	all: boolean;
	locked: boolean;
	onSet: (codes: string[], on: boolean) => void;
}) {
	const codes = actions.map((a) => a.code as string);
	const state = checkState(codes, granted, all);
	const box = (
		<Checkbox
			checked={state}
			disabled={locked}
			aria-label={visibleLabel ? undefined : label}
			title={codes.join("、")}
			onCheckedChange={(next) => onSet(codes, next === true)}
		/>
	);
	if (!visibleLabel) return box;
	return (
		// biome-ignore lint/a11y/noLabelWithoutControl: Checkbox 渲染为 button，由外层 label 提供可访问名称
		<label className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap">
			{box}
			{label}
		</label>
	);
}
