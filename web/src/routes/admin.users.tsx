import { PageShell } from "@features/admin-layout/ui/PageShell";
import { useAllRoles } from "@features/admin-roles/api/queries";
import { getRoleDisplayName, getRoleTagTone } from "@features/admin-roles/lib/utils";
import { usePagedQuery } from "@features/admin-shared/ui/data-table";
import {
	useAdminUsers,
	useBatchUpdateRole,
	useBatchUpdateStatus,
	useDeleteUser,
	useRestoreUser,
} from "@features/admin-users/api/queries";
import { type AdminUserDTO, LOGIN_METHOD_LABELS } from "@features/admin-users/model/types";
import { CreateUserDialog } from "@features/admin-users/ui/CreateUserDialog";
import { EditUserDialog } from "@features/admin-users/ui/EditUserDialog";
import { InviteDialog } from "@features/admin-users/ui/InviteDialog";
import { MergeUsersDialog } from "@features/admin-users/ui/MergeUsersDialog";
import { PeopleTabs } from "@features/admin-users/ui/PeopleTabs";
import { UserBadgesDialog } from "@features/admin-users/ui/UserBadgesDialog";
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
	exportToCsv,
	iconProps,
	SearchInput,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Tag,
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@violet/ui";
import {
	ArchiveRestore,
	BadgeCheck,
	Download,
	Merge,
	Pencil,
	Plus,
	RefreshCw,
	Trash2,
	UserCog,
	UserPlus,
} from "lucide-react";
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
	const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");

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
							{row.display_name && row.display_name !== row.username ? (
								<span className="truncate text-xs text-muted-foreground">
									@{row.username}
								</span>
							) : null}
						</div>
						<div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
							<span className="truncate" title={row.email}>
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
			cell: (row) => {
				const tone = getRoleTagTone(row.role, row.is_root);
				const label = getRoleDisplayName(roles, row.role, row.role, row.is_root);
				return <Tag tone={tone}>{label}</Tag>;
			},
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
				<Badge tone={row.is_active ? "ok" : "danger"}>
					{row.is_active ? "正常" : "已禁用"}
				</Badge>
			),
		},
		{
			key: "created_at",
			header: "创建时间",
			accessorKey: "created_at",
			sortable: true,
			width: "170px",
			fitContent: true,
			cell: (row) => formatDateTime(row.created_at, "second"),
		},
		{
			key: "actions",
			header: "操作",
			hideable: false,
			sticky: "right",
			align: "center",
			stopClickPropagation: true,
			cell: (row) => {
				// 安全防护分两层：
				// 编辑基础信息（用户名/邮箱/密码等）对 root/自己放开——后端 useradmin.Update
				// 只守卫角色/状态变更，基础信息本就可改，前端此前一刀切禁用是过度限制；
				// 破坏性操作（删除）维持全保护：root 不可被删；被委派超管仅 root 可操作；不可删自己。
				const isProtected =
					row.is_root ||
					(!isOperatorRoot && row.role === "superadmin") ||
					row.id === currentUserId;
				return (
					// 操作列点击不触发行点击：拦截在 DataTable 的 td 层（列声明 stopClickPropagation）
					<div className="v-table__row-actions gap-2">
						<PermissionGuard permission="user:list">
							<Tooltip>
								<TooltipTrigger asChild>
									<span>
										<Button
											iconOnly
											variant="ghost"
											size="sm"
											onClick={(e) => {
												e.stopPropagation();
												setEditingUser(row);
												setEditDialogOpen(true);
											}}
											aria-label={`编辑用户 ${row.username}`}
										>
											<Pencil {...iconProps(14)} />
										</Button>
									</span>
								</TooltipTrigger>
								<TooltipContent>编辑</TooltipContent>
							</Tooltip>
						</PermissionGuard>
						<PermissionGuard permission="chat:manage">
							<Tooltip>
								<TooltipTrigger asChild>
									<span>
										<Button
											iconOnly
											variant="ghost"
											size="sm"
											onClick={(e) => {
												e.stopPropagation();
												setBadgesUser(row);
												setBadgesDialogOpen(true);
											}}
											aria-label={`管理徽章 ${row.username}`}
										>
											<BadgeCheck {...iconProps(14)} />
										</Button>
									</span>
								</TooltipTrigger>
								<TooltipContent>聊天徽章</TooltipContent>
							</Tooltip>
						</PermissionGuard>
						{deletedView === "deleted" ? (
							<PermissionGuard permission="user:ban">
								<Tooltip>
									<TooltipTrigger asChild>
										<span>
											<Button
												iconOnly
												variant="ghost"
												size="sm"
												onClick={(e) => {
													e.stopPropagation();
													restoreUser.mutate(row.id);
												}}
												aria-label={`恢复用户 ${row.username}`}
											>
												<ArchiveRestore {...iconProps(14)} />
											</Button>
										</span>
									</TooltipTrigger>
									<TooltipContent>恢复</TooltipContent>
								</Tooltip>
							</PermissionGuard>
						) : (
							<PermissionGuard permission="user:ban">
								<Tooltip>
									<TooltipTrigger asChild>
										<span>
											<Button
												iconOnly
												variant="ghost"
												size="sm"
												className="text-destructive hover:bg-destructive/10 hover:text-destructive"
												disabled={isProtected}
												onClick={(e) => {
													e.stopPropagation();
													handleDelete(row);
												}}
												aria-label={`注销用户 ${row.username}`}
											>
												<Trash2 {...iconProps(14)} />
											</Button>
										</span>
									</TooltipTrigger>
									<TooltipContent>
										{isProtected ? "不可注销此用户" : "注销"}
									</TooltipContent>
								</Tooltip>
							</PermissionGuard>
						)}
						<PermissionGuard permission="user:ban">
							<Tooltip>
								<TooltipTrigger asChild>
									<span>
										<Button
											iconOnly
											variant="ghost"
											size="sm"
											disabled={deletedView === "deleted" || isProtected}
											onClick={(e) => {
												e.stopPropagation();
												setMergeTarget(row);
												setMergeDialogOpen(true);
											}}
											aria-label={`合并用户 ${row.username}`}
										>
											<Merge {...iconProps(14)} />
										</Button>
									</span>
								</TooltipTrigger>
								<TooltipContent>合并到其他账号</TooltipContent>
							</Tooltip>
						</PermissionGuard>
					</div>
				);
			},
		},
	];

	return (
		<TooltipProvider>
			<PageShell
				title="成员与权限"
				description="创建账号由管理员直接设定登录信息；邀请链接让对方自己注册。"
				action={
					<div className="flex items-center gap-2">
						<PermissionGuard permission="user:invite">
							<Button
								size="sm"
								variant="outline"
								onClick={() => setInviteDialogOpen(true)}
							>
								<UserPlus {...iconProps(14)} />
								邀请链接
							</Button>
						</PermissionGuard>
						<PermissionGuard permission="user:list">
							<Button size="sm" onClick={() => setCreateDialogOpen(true)}>
								<Plus {...iconProps(14)} />
								创建账号
							</Button>
						</PermissionGuard>
					</div>
				}
				sticky={
					<div className="flex flex-wrap items-center gap-3 pt-1">
						<PeopleTabs current="users" />
						<div className="min-w-50 max-w-80 flex-1">
							<SearchInput
								controlSize="sm"
								aria-label="搜索用户名或邮箱"
								defaultValue=""
								placeholder="搜索用户名 / 邮箱..."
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
						<Select
							value={density}
							onValueChange={(v) => setDensity(v as "comfortable" | "compact")}
						>
							<SelectTrigger className="h-9 w-30" aria-label="行密度">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="comfortable">标准密度</SelectItem>
								<SelectItem value="compact">紧凑密度</SelectItem>
							</SelectContent>
						</Select>
						<Button
							variant="outline"
							size="sm"
							onClick={() => refetch()}
							disabled={isLoading}
						>
							<RefreshCw {...iconProps(14)} />
							刷新
						</Button>
						<Button
							variant="outline"
							size="sm"
							onClick={() => {
								exportToCsv("用户列表", columns, sortedData);
								toast.success("已导出当前页 CSV");
							}}
						>
							<Download {...iconProps(14)} />
							导出 CSV
						</Button>
					</div>
				}
			>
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
											<SelectItem key={role.name} value={role.name || ""}>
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
					filtered={keyword.length > 0 || roleFilter !== "all" || statusFilter !== "all"}
					density={density}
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
					emptyDescription="还没有任何用户，点击上方按钮创建第一个账号"
				/>
			</PageShell>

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
