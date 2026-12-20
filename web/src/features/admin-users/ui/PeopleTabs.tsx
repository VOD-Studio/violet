import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { useNavigate } from "@tanstack/react-router";
import { Segmented } from "@violet/ui";

export type PeopleTab = "users" | "roles";

const TAB_PATH: Record<PeopleTab, "/admin/users" | "/admin/roles"> = {
	users: "/admin/users",
	roles: "/admin/roles",
};

/**
 * 「成员与权限」标题下的页签：用户清单与角色授权共用一个入口，按权限只显示能进的页签。
 * 只有一个页签可进时不显示切换。
 */
export function PeopleTabs({ current }: { current: PeopleTab }) {
	const navigate = useNavigate();
	const canViewUsers = useHasPermission("user:view");
	const canViewRoles = useHasPermission("role:view");
	const segments = [
		canViewUsers && { value: "users" as const, label: "用户" },
		canViewRoles && { value: "roles" as const, label: "角色与权限" },
	].filter(Boolean) as { value: PeopleTab; label: string }[];
	if (segments.length < 2) return null;
	return (
		<Segmented
			aria-label="成员与权限"
			value={current}
			onValueChange={(next: PeopleTab) => void navigate({ to: TAB_PATH[next] })}
			segments={segments}
		/>
	);
}
