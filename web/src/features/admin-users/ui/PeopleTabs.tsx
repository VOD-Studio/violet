import { listRoles } from "@features/admin-roles/api/client";
import { adminRolesKeys } from "@features/admin-roles/api/keys";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Tabs, TabsContent, TabsCount, TabsList, TabsTrigger } from "@violet/ui";
import type { ReactNode } from "react";
import { listUsers } from "../api/client";
import { adminUsersKeys } from "../api/keys";

export type PeopleTab = "users" | "roles";

const TAB_PATH: Record<PeopleTab, "/admin/users" | "/admin/roles"> = {
	users: "/admin/users",
	roles: "/admin/roles",
};

const COUNT_QUERY = { page: 1, limit: 1 } as const;

/** 两个页签都能进时才显示切换；只能进一个时页面直接展示内容。 */
function usePeopleTabsVisible() {
	const canViewUsers = useHasPermission("user:view");
	const canViewRoles = useHasPermission("role:view");
	return { canViewUsers, canViewRoles, visible: canViewUsers && canViewRoles };
}

/**
 * 「成员与权限」页签的外层：用户清单与角色授权共用一个入口，切换时跳到对应页面。
 * 只有一个页签可进时不渲染页签，直接展示内容。
 */
export function PeopleTabs({ current, children }: { current: PeopleTab; children: ReactNode }) {
	const navigate = useNavigate();
	const { visible } = usePeopleTabsVisible();
	if (!visible) return <>{children}</>;
	return (
		<Tabs
			value={current}
			onValueChange={(next) => void navigate({ to: TAB_PATH[next as PeopleTab] })}
			className="h-full min-w-0"
		>
			{children}
		</Tabs>
	);
}

/** 标题下的下划线页签，各带数量（活跃用户数、角色数）。 */
export function PeopleTabsList() {
	const { canViewUsers, canViewRoles, visible } = usePeopleTabsVisible();
	const users = useQuery({
		queryKey: adminUsersKeys.list(COUNT_QUERY),
		queryFn: () => listUsers(COUNT_QUERY),
		enabled: visible && canViewUsers,
		staleTime: 60 * 1000,
		select: (paged) => paged.pagination?.total,
	});
	const roles = useQuery({
		queryKey: adminRolesKeys.list(COUNT_QUERY),
		queryFn: () => listRoles(COUNT_QUERY),
		enabled: visible && canViewRoles,
		staleTime: 60 * 1000,
		select: (paged) => paged.pagination?.total,
	});
	if (!visible) return null;
	return (
		<div className="border-b border-edge-hairline">
			<TabsList aria-label="成员与权限" className="-mb-px border-b-0">
				<TabsTrigger value="users">
					用户
					{users.data !== undefined ? <TabsCount>{users.data}</TabsCount> : null}
				</TabsTrigger>
				<TabsTrigger value="roles">
					角色与权限
					{roles.data !== undefined ? <TabsCount>{roles.data}</TabsCount> : null}
				</TabsTrigger>
			</TabsList>
		</div>
	);
}

/** 当前页签的内容区；不显示页签时原样渲染。 */
export function PeopleTabPanel({
	current,
	className,
	children,
}: {
	current: PeopleTab;
	className?: string;
	children: ReactNode;
}) {
	const { visible } = usePeopleTabsVisible();
	if (!visible) return <div className={className}>{children}</div>;
	return (
		<TabsContent value={current} className={className}>
			{children}
		</TabsContent>
	);
}
