import { PageShell } from "@features/admin-layout/ui/PageShell";
import { useDeleteRole } from "@features/admin-roles/api/queries";
import type { RoleDTO } from "@features/admin-roles/model/types";
import { CreateRoleDialog } from "@features/admin-roles/ui/CreateRoleDialog";
import { EditRoleDialog } from "@features/admin-roles/ui/EditRoleDialog";
import { RoleGrantEditor } from "@features/admin-roles/ui/RoleGrantEditor";
import { PeopleTabPanel, PeopleTabs, PeopleTabsList } from "@features/admin-users/ui/PeopleTabs";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { createFileRoute } from "@tanstack/react-router";
import { ConfirmDialog } from "@violet/ui";
import { useState } from "react";

export const Route = createFileRoute("/admin/roles")({
	component: AdminRolesPage,
});

/**
 * 成员与权限 · 角色与权限：左边角色清单，右边给选中角色授权。
 * 权限本身的定义在「权限定义」页维护。
 */
function AdminRolesPage() {
	const canManage = useHasPermission("role:manage");
	const [createDialogOpen, setCreateDialogOpen] = useState(false);
	const [editingRole, setEditingRole] = useState<RoleDTO | null>(null);
	const [deletingRole, setDeletingRole] = useState<RoleDTO | null>(null);
	const deleteRole = useDeleteRole();

	const handleConfirmDelete = () => {
		if (!deletingRole?.id) return;
		deleteRole.mutate(deletingRole.id, {
			onSuccess: () => setDeletingRole(null),
		});
	};

	return (
		<PeopleTabs current="roles">
			<PageShell title="成员与权限" sticky={<PeopleTabsList />}>
				<PeopleTabPanel current="roles" className="pt-4">
					<RoleGrantEditor
						canManage={canManage}
						onCreate={() => setCreateDialogOpen(true)}
						onEdit={setEditingRole}
						onDelete={setDeletingRole}
					/>
				</PeopleTabPanel>

				<CreateRoleDialog open={createDialogOpen} onOpenChange={setCreateDialogOpen} />

				{editingRole && (
					<EditRoleDialog
						open
						onOpenChange={(open) => {
							if (!open) setEditingRole(null);
						}}
						role={editingRole}
					/>
				)}

				<ConfirmDialog
					open={deletingRole !== null}
					onOpenChange={(open) => {
						if (!open) setDeletingRole(null);
					}}
					onConfirm={handleConfirmDelete}
					title="确认删除角色"
					description={
						`确定要删除角色 ${deletingRole?.name} 吗？` +
						((deletingRole?.user_count || 0) > 0
							? `\n警告：该角色下有 ${deletingRole?.user_count} 个用户，删除后这些用户将失去此角色。`
							: "")
					}
					confirmLabel="删除"
					loading={deleteRole.isPending}
				/>
			</PageShell>
		</PeopleTabs>
	);
}
