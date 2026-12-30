import type { AdminUserDTO } from "@features/admin-users/model/types";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Route } from "../admin.users";

vi.mock("@tanstack/react-router", () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({ options }),
	useNavigate: () => vi.fn(),
	Link: ({ to, search: _, ...props }: ComponentProps<"a"> & { to: string; search?: unknown }) => (
		<a href={to} {...props} />
	),
}));

const { users, mutation, calls } = vi.hoisted(() => {
	const calls: Record<string, unknown[]> = {};
	const mutation = (name: string) => () => ({
		mutate: (arg: unknown) => {
			calls[name] = [...(calls[name] ?? []), arg];
		},
		isPending: false,
	});
	const users: AdminUserDTO[] = [
		{
			id: "u1",
			username: "lin",
			display_name: "林",
			email: "lin@example.com",
			role: "admin",
			is_root: false,
			email_verified: false,
			is_active: true,
			is_deleted: false,
			bio: "",
			avatar_url: "",
			created_at: "2026-12-01T00:00:00Z",
			login_methods: ["password", "github"],
		},
		{
			id: "u2",
			username: "oauth-only",
			display_name: "",
			email: "o@example.com",
			role: "user",
			is_root: false,
			email_verified: true,
			is_active: false,
			is_deleted: false,
			bio: "",
			avatar_url: "",
			created_at: "2026-12-02T00:00:00Z",
			login_methods: ["google"],
		},
	];
	users.push({
		id: "me",
		username: "self",
		display_name: "",
		email: "me@example.com",
		role: "admin",
		is_root: false,
		email_verified: true,
		is_active: true,
		is_deleted: false,
		bio: "",
		avatar_url: "",
		created_at: "2026-12-03T00:00:00Z",
		login_methods: ["password"],
	});
	return { users, mutation, calls };
});
vi.mock("@features/admin-users/api/queries", () => ({
	useAdminUsers: () => ({
		data: { data: users, pagination: { page: 1, limit: 20, total: 2, total_pages: 1 } },
		isLoading: false,
		error: null,
		refetch: vi.fn(),
	}),
	useBatchUpdateRole: mutation("batchRole"),
	useBatchUpdateStatus: mutation("batchStatus"),
	useDeleteUser: mutation("delete"),
	useRestoreUser: mutation("restore"),
	useUpdateUserRole: mutation("role"),
	useUpdateUserStatus: mutation("status"),
	useRevokeUserSessions: mutation("revoke"),
}));
vi.mock("@features/admin-roles/api/queries", () => ({
	useAllRoles: () => ({
		data: [
			{ id: 1, name: "admin", description: "管理员" },
			{ id: 2, name: "user", description: "普通用户" },
			{ id: 3, name: "superadmin", description: "超级管理员" },
		],
	}),
}));
vi.mock("@features/admin-users/ui/PeopleTabs", () => ({
	PeopleTabs: ({ children }: { children: ReactNode }) => <>{children}</>,
	PeopleTabsList: () => <div>页签</div>,
	PeopleTabPanel: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/features/auth/api/queries", () => ({ useMe: () => ({ data: { id: "me" } }) }));
vi.mock("@features/auth/hooks/usePermissions", () => ({ useHasPermission: () => true }));
vi.mock("@features/auth/ui/PermissionGuard", () => ({
	PermissionGuard: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@features/admin-users/ui/InviteDialog", () => ({ InviteDialog: () => null }));
vi.mock("@features/admin-users/ui/CreateUserDialog", () => ({ CreateUserDialog: () => null }));

const Page = Route.options.component as React.ComponentType;

describe("/admin/users 成员与权限", () => {
	afterEach(cleanup);

	it("工具栏是搜索名字或邮箱，主动作是邀请，创建账号另列", () => {
		render(<Page />);
		expect(screen.getByRole("searchbox", { name: "搜索用户" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "邀请" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "创建账号" })).toBeTruthy();
	});

	it("用户格先放名称与邮箱，再列角色、登录方式与状态，不展示最近活跃", () => {
		render(<Page />);
		const lin = screen.getByText("@lin").closest("tr");
		expect(lin).toBeTruthy();
		const row = within(lin as HTMLElement);
		expect(row.getAllByText("林").length).toBeGreaterThan(0);
		expect(row.getByText("lin@example.com")).toBeTruthy();
		expect(row.getByText("未验证")).toBeTruthy();
		expect(row.getByText("密码 · GitHub")).toBeTruthy();
		expect(row.getByText("正常")).toBeTruthy();

		const oauth = within(screen.getByText("oauth-only").closest("tr") as HTMLElement);
		expect(oauth.getByText("Google")).toBeTruthy();
		expect(oauth.getByText("已禁用")).toBeTruthy();
		expect(screen.queryByText("最近活跃")).toBeNull();
	});

	it("自己那行带「你」，角色锁定；别人的角色可在行内改", async () => {
		render(<Page />);
		const self = within(screen.getByText("self").closest("tr") as HTMLElement);
		expect(self.getByText("你")).toBeTruthy();
		expect(self.queryByRole("button", { name: /修改 .* 的角色/ })).toBeNull();

		await userEvent.click(screen.getByRole("button", { name: "修改 林 的角色，当前是管理员" }));
		expect(screen.queryByRole("menuitemradio", { name: /超级管理员/ })).toBeNull();
		await userEvent.click(screen.getByRole("menuitemradio", { name: /普通用户/ }));
		expect(calls.role).toContainEqual({ id: "u1", data: { role: "user" } });
	});

	it("行尾菜单可以让对方退出所有设备、禁用；自己那行这些项不可用", async () => {
		render(<Page />);
		await userEvent.click(screen.getByRole("button", { name: "更多操作：林" }));
		await userEvent.click(screen.getByRole("menuitem", { name: /退出所有设备/ }));
		expect(calls.revoke).toContain("u1");

		await userEvent.click(screen.getByRole("button", { name: "更多操作：林" }));
		await userEvent.click(screen.getByRole("menuitem", { name: /禁用/ }));
		expect(calls.status).toContainEqual({ id: "u1", data: { is_active: false } });

		await userEvent.click(screen.getByRole("button", { name: "更多操作：self" }));
		expect(
			screen.getByRole("menuitem", { name: /退出所有设备/ }).getAttribute("aria-disabled"),
		).toBe("true");
	});
});
