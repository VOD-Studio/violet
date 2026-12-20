import type { AdminUserDTO } from "@features/admin-users/model/types";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Route } from "../admin.users";

vi.mock("@tanstack/react-router", () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({ options }),
	useNavigate: () => vi.fn(),
}));

const { users, mutation } = vi.hoisted(() => {
	const mutation = () => ({ mutate: () => {}, isPending: false });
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
	return { users, mutation };
});
vi.mock("@features/admin-users/api/queries", () => ({
	useAdminUsers: () => ({
		data: { data: users, pagination: { page: 1, limit: 20, total: 2, total_pages: 1 } },
		isLoading: false,
		error: null,
		refetch: vi.fn(),
	}),
	useBatchUpdateRole: mutation,
	useBatchUpdateStatus: mutation,
	useDeleteUser: mutation,
	useRestoreUser: mutation,
}));
vi.mock("@features/admin-roles/api/queries", () => ({
	useAllRoles: () => ({ data: [{ id: 1, name: "admin", description: "管理员" }] }),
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

	it("标题下是用户与角色页签，主动作是创建账号，邀请链接另列", () => {
		render(<Page />);
		expect(screen.getByRole("radio", { name: "用户" })).toBeTruthy();
		expect(screen.getByRole("radio", { name: "角色与权限" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "创建账号" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "邀请链接" })).toBeTruthy();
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
});
