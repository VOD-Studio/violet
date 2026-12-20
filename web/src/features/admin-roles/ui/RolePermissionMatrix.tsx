import { useAdminPermissions } from "@features/admin-permissions/api/queries";
import type { PermissionDTO } from "@features/admin-permissions/model/types";
import { Badge, Button, Spinner } from "@violet/ui";
import { Check, Minus } from "lucide-react";
import { Fragment } from "react";
import { useEveryRole } from "../api/queries";
import type { RoleDTO } from "../model/types";

/** 通配码表示该角色固有全部权限（超级管理员）。 */
function grants(role: RoleDTO, code: string): boolean {
	const codes = role.permission_codes ?? [];
	return codes.includes("*") || codes.includes(code);
}

function roleLabel(role: RoleDTO): string {
	return role.description || role.name || String(role.id);
}

/**
 * 授权对照：行是权限（按菜单分组），列是角色，只读。
 * 修改仍走各角色的「配置权限」，这里用于横向比较各角色能做什么。
 */
export function RolePermissionMatrix({
	onConfigure,
	canManage,
}: {
	onConfigure: (role: RoleDTO) => void;
	canManage: boolean;
}) {
	const roles = useEveryRole();
	const permissions = useAdminPermissions();

	if (roles.isLoading || permissions.isLoading) {
		return (
			<div className="flex justify-center py-10">
				<Spinner aria-label="正在加载授权对照" />
			</div>
		);
	}
	if (roles.isError || permissions.isError) {
		return (
			<div className="flex flex-col items-center gap-2 py-10 text-sm text-muted-foreground">
				<p>授权对照加载失败</p>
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

	const roleList = roles.data ?? [];
	const menus: PermissionDTO[] = permissions.data ?? [];

	return (
		<div className="min-h-0 overflow-auto rounded-xl border border-edge-hairline">
			<table className="w-full border-collapse text-sm">
				<caption className="sr-only">各角色授权对照</caption>
				<thead className="sticky top-0 z-10 bg-card">
					<tr>
						<th
							scope="col"
							className="sticky left-0 z-10 min-w-44 bg-card px-3 py-2 text-left font-medium"
						>
							权限
						</th>
						{roleList.map((role) => (
							<th
								key={role.id}
								scope="col"
								className="min-w-24 px-3 py-2 text-center font-medium whitespace-nowrap"
							>
								<div>{roleLabel(role)}</div>
								{canManage && !role.permission_codes?.includes("*") ? (
									<Button
										size="sm"
										variant="ghost"
										className="mt-1 h-6 px-2 text-xs"
										onClick={() => onConfigure(role)}
										aria-label={`配置权限 ${roleLabel(role)}`}
									>
										配置
									</Button>
								) : role.permission_codes?.includes("*") ? (
									<Badge className="mt-1">全部</Badge>
								) : null}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{menus.map((menu) => (
						<Fragment key={menu.id ?? menu.code}>
							<tr className="border-t border-edge-hairline bg-muted/40">
								<th
									scope="rowgroup"
									colSpan={roleList.length + 1}
									className="sticky left-0 px-3 py-1.5 text-left text-xs font-medium text-muted-foreground"
								>
									{menu.name || menu.code}
								</th>
							</tr>
							{(menu.children ?? []).map((action) => {
								const code = action.code ?? "";
								return (
									<tr
										key={action.id ?? code}
										className="border-t border-edge-hairline"
									>
										<th
											scope="row"
											className="sticky left-0 bg-card px-3 py-1.5 text-left font-normal"
										>
											<div>{action.name || code}</div>
											<div className="font-mono text-[11px] text-muted-foreground">
												{code}
											</div>
										</th>
										{roleList.map((role) => {
											const allowed = grants(role, code);
											return (
												<td
													key={role.id}
													className="px-3 py-1.5 text-center"
												>
													{allowed ? (
														<Check
															className="mx-auto size-4 text-success"
															aria-label={`${roleLabel(role)}：允许`}
														/>
													) : (
														<Minus
															className="mx-auto size-4 text-muted-foreground/50"
															aria-label={`${roleLabel(role)}：不允许`}
														/>
													)}
												</td>
											);
										})}
									</tr>
								);
							})}
						</Fragment>
					))}
				</tbody>
			</table>
		</div>
	);
}
