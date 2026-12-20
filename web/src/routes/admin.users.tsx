import { PageShell } from "@features/admin-layout/ui/PageShell";
import { useAllRoles } from "@features/admin-roles/api/queries";
import { usePagedQuery } from "@features/admin-shared/ui/data-table";
import {
	useAdminUsers,
	useBatchUpdateRole,
	useBatchUpdateStatus,
	useDeleteUser,
	useRestoreUser,
	useRevokeUserSessions,
	useUpdateUserRole,
	useUpdateUserStatus,
} from "@features/admin-users/api/queries";
import { type AdminUserDTO, LOGIN_METHOD_LABELS } from "@features/admin-users/model/types";
import { CreateUserDialog } from "@features/admin-users/ui/CreateUserDialog";
import { EditUserDialog } from "@features/admin-users/ui/EditUserDialog";
import { InviteDialog } from "@features/admin-users/ui/InviteDialog";
import { MergeUsersDialog } from "@features/admin-users/ui/MergeUsersDialog";
import { PeopleTabPanel, PeopleTabs, PeopleTabsList } from "@features/admin-users/ui/PeopleTabs";
import { UserBadgesDialog } from "@features/admin-users/ui/UserBadgesDialog";
import { UserRoleCell } from "@features/admin-users/ui/UserRoleCell";
import { UserRowMenu } from "@features/admin-users/ui/UserRowMenu";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { PermissionGuard } from "@features/auth/ui/PermissionGuard";
import { formatDateTime } from "@shared/lib/date";
import { createFileRoute } from "@tanstack/react-router";
import type { DataTableColumn, DataTableSort } from "@violet/ui";
import {
	Avatar,
	Badge,
	Button,
	ConfirmDialog,
	DataTable,
	iconProps,
	SearchInput,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	TooltipProvider,
} from "@violet/ui";
import { Plus, Trash2, UserCog, UserPlus } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useMe } from "@/features/auth/api/queries";
import { toAvatarItem } from "@/shared/lib/avatar-user";

export const Route = createFileRoute("/admin/users")({
	component: AdminUsers,
});

/** 列表没有最近活跃数据，登录方式按账号实际可用的方式列出。 */
function loginMethodsLabel(user: AdminUserDTO): string {
	const methods = user.login_methods ?? [];
	return methods.length > 0 ? methods.map((m) => LOGIN_METHOD_LABELS[m]).join(" · ") : "—";
}

function AdminUsers() {
	const [sort, setSort] = useState<DataTableSort | null>(null);
	const [keyword, setKeyword] = useState("");
	const [roleFilter, setRoleFilter] = useState<string>("all");
	const [statusFilter, setStatusFilter] = useState<string>("all");
	// 注销视图：active（缺省，仅活跃）/ deleted（仅已注销，行内提供恢复）
	const [deletedView, setDeletedView] = useState<"active" | "deleted">("active");
	const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

	// TODO: 用户列表当前为客户端排序，分页场景下排序结果不准确。
	// 需后端 /admin/users 支持 sort_by + order 查询参数后改为服务端排序。

	// 对话框状态
	const [createDialogOpen, setCreateDialogOpen] = useState(false);
	const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
	const [editDialogOpen, setEditDialogOpen] = useState(false);
	const [editingUser, setEditingUser] = useState<AdminUserDTO | null>(null);
	const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
	const [badgesDialogOpen, setBadgesDialogOpen] = useState(false);
	const [badgesUser, setBadgesUser] = useState<AdminUserDTO | null>(null);
	const [mergeDialogOpen, setMergeDialogOpen] = useState(false);
	const [mergeTarget, setMergeTarget] = useState<AdminUserDTO | null>(null);
	const [deletingUserId, setDeletingUserId] = useState<string | null>(null);

	// 权限检查
	const canUpdateUser = useHasPermission("user:list"); // 编辑用户权限
	const canUpdateRole = useHasPermission("user:update-role");

	// 当前登录用户（用于「是不是自己」的判断，禁止删/改自己）
	const { data: me } = useMe();
	const currentUserId = me?.id;
	// 当前登录用户是否为 root
	const isOperatorRoot = me?.is_root === true;

	// 查询角色列表
	const { data: roles = [] } = useAllRoles();

	// 防抖搜索关键词（由 SearchInput 内部防抖，onSearch 回写）
	const {
		data: response,
		isLoading,
		error,
		refetch,
		pagination,
		setPage,
	} = usePagedQuery(useAdminUsers, {
		keyword: keyword || undefined,
		role: roleFilter === "all" ? undefined : roleFilter,
		is_active: statusFilter === "all" ? undefined : statusFilter === "active",
		status: deletedView,
	});

	// Mutations
	const batchUpdateStatus = useBatchUpdateStatus();
	const batchUpdateRole = useBatchUpdateRole();
	const deleteUser = useDeleteUser();
	const restoreUser = useRestoreUser();
	const updateUserRole = useUpdateUserRole();
	const updateUserStatus = useUpdateUserStatus();
	const revokeSessions = useRevokeUserSessions();

	// 批量选中是否含受保护用户（root 或自己）——含则禁用批量改/禁用
	// 注：被委派超管可被 root 批量处置，故此处只保护 root。
	const selectedHasProtected = useMemo(() => {
		if (!response?.data || selectedIds.size === 0) return false;
		return response.data.some(
			(u) => selectedIds.has(u.id) && (u.is_root || u.id === currentUserId),
		);
	}, [response?.data, selectedIds, currentUserId]);

	// 客户端排序（如果后端不支持排序）
	const sortedData = useMemo(() => {
		if (!response?.data || !sort) return response?.data || [];
		const copy = [...response.data];
		copy.sort((a, b) => {
			const av = a[sort.key as keyof AdminUserDTO];
			const bv = b[sort.key as keyof AdminUserDTO];
			const cmp = String(av).localeCompare(String(bv), "zh");
			return sort.order === "asc" ? cmp : -cmp;
		});
		return copy;
	}, [response?.data, sort]);

	const handleDelete = (user: AdminUserDTO) => {
		setDeletingUserId(user.id);
		setDeleteConfirmOpen(true);
	};

	const handleConfirmDelete = () => {
		if (!deletingUserId) return;
		deleteUser.mutate(deletingUserId, {
			onSuccess: () => {
				setDeleteConfirmOpen(false);
				setDeletingUserId(null);
			},
		});
	};

	const handleBatchDisable = () => {
		if (selectedIds.size === 0) return;
		batchUpdateStatus.mutate(
			{
				ids: Array.from(selectedIds),
				is_active: false,
			},
			{
				onSuccess: () => {
					setSelectedIds(new Set());
				},
			},
		);
	};

	const handleBatchEnable = () => {
		if (selectedIds.size === 0) return;
		batchUpdateStatus.mutate(
			{
				ids: Array.from(selectedIds),
				is_active: true,
			},
			{
				onSuccess: () => {
					setSelectedIds(new Set());
				},
			},
		);
	};

	const handleBatchChangeRole = (role: string) => {
		if (selectedIds.size === 0) return;
		batchUpdateRole.mutate(
			{
				ids: Array.from(selectedIds),
				role,
			},
			{
				onSuccess: () => {
					setSelectedIds(new Set());
				},
			},
		);
	};

	const columns: DataTableColumn<AdminUserDTO>[] = [
		{
			key: "username",
			header: "用户",
			hideable: false,
			accessorKey: "username",
			sortable: true,
			cell: (row) => (
				<div className="flex min-w-0 items-center gap-3">
					<Avatar {...toAvatarItem(row)} size={32} imgProps={{ loading: "lazy" }} />
					<div className="min-w-0">
						<div className="flex min-w-0 items-center gap-1.5">
							<span className="truncate font-medium">
								{row.display_name || row.username}
							</span>
							{row.id === currentUserId ? <Badge tone="accent">你</Badge> : null}
							{row.display_name && row.display_name !== row.username ? (
								<span className="truncate text-xs text-muted-foreground">
									@{row.username}
								</span>
							) : null}
						</div>
						<div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
							<span className="truncate font-mono" title={row.email}>
								{row.email}
							</span>
							{!row.email_verified ? <Badge tone="off">未验证</Badge> : null}
						</div>
					</div>
				</div>
			),
			exportValue: (row) => `${row.display_name || row.username} <${row.email}>`,
		},
		{
			key: "role",
			header: "角色",
			sortable: true,
			stopClickPropagation: true,
			cell: (row) => (
				<UserRoleCell
					user={row}
					roles={roles}
					locked={
						!canUpdateRole ||
						deletedView === "deleted" ||
						row.is_root ||
						row.id === currentUserId ||
						(!isOperatorRoot && row.role === "superadmin")
					}
					canGrantSuperadmin={isOperatorRoot}
					pending={updateUserRole.isPending && updateUserRole.variables?.id === row.id}
					onChange={(role) => updateUserRole.mutate({ id: row.id, data: { role } })}
				/>
			),
		},
		{
			key: "login_methods",
			header: "登录方式",
			cell: (row) => (
				<span className="text-sm text-muted-foreground">{loginMethodsLabel(row)}</span>
			),
			exportValue: loginMethodsLabel,
		},
		{
			key: "is_active",
			header: "状态",
			cell: (row) => (
				<span className="inline-flex items-center gap-1.5 text-sm">
					<i
						aria-hidden="true"
						className={`size-1.5 rounded-full ${row.is_active ? "bg-success" : "bg-destructive"}`}
					/>
					{row.is_active ? "正常" : "已禁用"}
				</span>
			),
		},
		{
			key: "actions",
			header: <span className="sr-only">更多操作</span>,
			hideable: false,
			sticky: "right",
			width: "56px",
			align: "center",
			stopClickPropagation: true,
			cell: (row) => {
				// 破坏性操作（禁用、退出所有设备、注销、合并）对受保护账号关闭：
				// root 不可处置；被委派超管仅 root 可处置；不可处置自己。编辑基础信息不受限。
				const isProtected =
					row.is_root ||
					(!isOperatorRoot && row.role === "superadmin") ||
					row.id === currentUserId;
				return (
					<UserRowMenu
						user={row}
						deleted={deletedView === "deleted"}
						protectedAccount={isProtected}
						onEdit={() => {
							setEditingUser(row);
							setEditDialogOpen(true);
						}}
						onBadges={() => {
							setBadgesUser(row);
							setBadgesDialogOpen(true);
						}}
						onMerge={() => {
							setMergeTarget(row);
							setMergeDialogOpen(true);
						}}
						onRevokeSessions={() => revokeSessions.mutate(row.id)}
						onToggleActive={() =>
							updateUserStatus.mutate({
								id: row.id,
								data: { is_active: !row.is_active },
							})
						}
						onDelete={() => handleDelete(row)}
						onRestore={() => restoreUser.mutate(row.id)}
					/>
				);
			},
		},
	];

	return (
		<TooltipProvider>
			<PeopleTabs current="users">
				<PageShell
					title="成员与权限"
					sticky={
						<>
							<PeopleTabsList />
							<div className="flex flex-wrap items-center gap-3 pt-3">
								<div className="min-w-50 max-w-80 flex-1">
									<SearchInput
										controlSize="sm"
										aria-label="搜索用户"
										defaultValue=""
										placeholder="搜索名字或邮箱"
										onSearch={(v) => {
											setKeyword(v);
											setPage(1);
										}}
									/>
								</div>
								<Select value={roleFilter} onValueChange={setRoleFilter}>
									<SelectTrigger className="h-9 w-30" aria-label="角色筛选">
										<SelectValue placeholder="选择角色" />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="all">全部角色</SelectItem>
										{roles.map((role) => (
											<SelectItem key={role.name} value={role.name || ""}>
												{role.description || role.name}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
								<Select value={statusFilter} onValueChange={setStatusFilter}>
									<SelectTrigger className="h-9 w-30" aria-label="状态筛选">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="all">全部状态</SelectItem>
										<SelectItem value="active">正常</SelectItem>
										<SelectItem value="inactive">已禁用</SelectItem>
									</SelectContent>
								</Select>
								<Select
									value={deletedView}
									onValueChange={(v) => setDeletedView(v as "active" | "deleted")}
								>
									<SelectTrigger className="h-9 w-30" aria-label="注销视图">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="active">活跃用户</SelectItem>
										<SelectItem value="deleted">已注销</SelectItem>
									</SelectContent>
								</Select>
								<span className="flex-1" />
								<PermissionGuard permission="user:list">
									<Button
										size="sm"
										variant="outline"
										onClick={() => setCreateDialogOpen(true)}
									>
										<UserPlus {...iconProps(14)} />
										创建账号
									</Button>
								</PermissionGuard>
								<PermissionGuard permission="user:invite">
									<Button size="sm" onClick={() => setInviteDialogOpen(true)}>
										<Plus {...iconProps(14)} />
										邀请
									</Button>
								</PermissionGuard>
							</div>
						</>
					}
				>
					<PeopleTabPanel current="users" className="flex min-h-0 flex-1 flex-col">
						<DataTable
							columns={columns}
							data={sortedData}
							keyExtractor={(row) => row.id}
							pagination={pagination}
							sort={sort}
							onSortChange={setSort}
							selectable
							selectedIds={selectedIds}
							onSelectionChange={setSelectedIds}
							bulkActions={
								<>
									<PermissionGuard permission="user:ban">
										<Button
											variant="outline"
											size="sm"
											onClick={handleBatchEnable}
											disabled={
												selectedIds.size === 0 ||
												batchUpdateStatus.isPending ||
												selectedHasProtected
											}
										>
											启用
										</Button>
									</PermissionGuard>
									<PermissionGuard permission="user:ban">
										<Button
											variant="destructive"
											size="sm"
											onClick={handleBatchDisable}
											disabled={
												selectedIds.size === 0 ||
												batchUpdateStatus.isPending ||
												selectedHasProtected
											}
										>
											<Trash2 {...iconProps(14)} />
											禁用
										</Button>
									</PermissionGuard>
									<PermissionGuard permission="user:update-role">
										<Select
											value="batch-role"
											onValueChange={(role) => handleBatchChangeRole(role)}
											disabled={
												selectedIds.size === 0 ||
												batchUpdateRole.isPending ||
												selectedHasProtected
											}
										>
											<SelectTrigger controlSize="sm" className="w-40">
												<UserCog {...iconProps(14, "mr-1")} />
												修改角色
											</SelectTrigger>
											<SelectContent>
												{roles.map((role) => (
													<SelectItem
														key={role.name}
														value={role.name || ""}
													>
														设为{role.description || role.name}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									</PermissionGuard>
								</>
							}
							loading={isLoading}
							error={error ? new Error(error.message) : null}
							onRetry={() => refetch()}
							storageKey="admin-users-columns"
							filtered={
								keyword.length > 0 || roleFilter !== "all" || statusFilter !== "all"
							}
							resizable
							expandable
							renderExpandedRow={(row) => (
								<div className="text-muted-foreground space-y-1 text-sm">
									<p>ID：{row.id}</p>
									<p>显示名：{row.display_name || row.username}</p>
									<p>邮箱：{row.email}</p>
									<p>角色：{row.role}</p>
									<p>状态：{row.is_active ? "正常" : "已禁用"}</p>
									<p>邮箱验证：{row.email_verified ? "已验证" : "未验证"}</p>
									<p>个人简介：{row.bio || "无"}</p>
									<p>创建时间：{formatDateTime(row.created_at, "second")}</p>
								</div>
							)}
							onRowClick={(row) => {
								// 行点击即编辑：基础信息对 root/自己放开（危险字段在 EditUserDialog 内禁用）
								if (canUpdateUser) {
									setEditingUser(row);
									setEditDialogOpen(true);
								} else {
									toast.error("您没有编辑用户的权限");
								}
							}}
							caption="用户列表"
							emptyTitle="暂无用户"
							emptyDescription="还没有任何用户，点击上方按钮邀请或创建第一个账号"
						/>
					</PeopleTabPanel>
				</PageShell>
			</PeopleTabs>

			{/* 邀请注册对话框 */}
			<InviteDialog open={inviteDialogOpen} onOpenChange={setInviteDialogOpen} />

			{/* 创建用户对话框 */}
			<CreateUserDialog
				open={createDialogOpen}
				onOpenChange={setCreateDialogOpen}
				isOperatorRoot={isOperatorRoot}
			/>

			{/* 编辑用户对话框 */}
			{editingUser && (
				<EditUserDialog
					open={editDialogOpen}
					onOpenChange={setEditDialogOpen}
					user={editingUser}
					currentUserId={currentUserId}
					isOperatorRoot={isOperatorRoot}
				/>
			)}

			{/* 聊天徽章授予对话框 */}
			{badgesUser && (
				<UserBadgesDialog
					open={badgesDialogOpen}
					onOpenChange={setBadgesDialogOpen}
					user={badgesUser}
				/>
			)}

			{/* 注销确认对话框 */}
			<ConfirmDialog
				open={deleteConfirmOpen}
				onOpenChange={setDeleteConfirmOpen}
				title="确认注销用户"
				description="注销后该用户不可登录、历史内容以「已注销用户」展示，邮箱等身份释放可被新用户注册；后台可在「已注销」视图中恢复。"
				confirmLabel="注销"
				onConfirm={handleConfirmDelete}
				loading={deleteUser.isPending}
			/>

			{/* 合并账号对话框 */}
			{mergeTarget && (
				<MergeUsersDialog
					open={mergeDialogOpen}
					onOpenChange={setMergeDialogOpen}
					user={mergeTarget}
				/>
			)}
		</TooltipProvider>
	);
}
