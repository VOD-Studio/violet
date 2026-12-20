import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RolePermissionMatrix } from "../RolePermissionMatrix";

vi.mock("../../api/queries", () => ({
	useEveryRole: () => ({
		data: [
			{ id: 1, name: "superadmin", description: "超级管理员", permission_codes: ["*"] },
			{ id: 2, name: "editor", description: "编辑", permission_codes: ["post:view"] },
		],
		isLoading: false,
		isError: false,
	}),
}));
vi.mock("@features/admin-permissions/api/queries", () => ({
	useAdminPermissions: () => ({
		data: [
			{
				id: 10,
				code: "post",
				name: "文章",
				type: "menu",
				children: [
					{ id: 11, code: "post:view", name: "查看文章", type: "action" },
					{ id: 12, code: "post:delete", name: "删除文章", type: "action" },
				],
			},
		],
		isLoading: false,
		isError: false,
	}),
}));

describe("RolePermissionMatrix 授权对照", () => {
	it("按菜单分组列出权限，逐角色标明是否允许，通配角色全部允许", () => {
		render(<RolePermissionMatrix canManage onConfigure={vi.fn()} />);
		expect(screen.getByRole("rowheader", { name: /查看文章/ })).toBeTruthy();
		expect(screen.getAllByLabelText("超级管理员：允许")).toHaveLength(2);
		expect(screen.getAllByLabelText("编辑：允许")).toHaveLength(1);
		expect(screen.getAllByLabelText("编辑：不允许")).toHaveLength(1);
		expect(screen.getByText("全部")).toBeTruthy();
	});

	it("有管理权时从列头进入配置权限，通配角色不可配置", async () => {
		const onConfigure = vi.fn();
		render(<RolePermissionMatrix canManage onConfigure={onConfigure} />);
		expect(screen.queryByRole("button", { name: "配置权限 超级管理员" })).toBeNull();
		await userEvent.click(screen.getByRole("button", { name: "配置权限 编辑" }));
		expect(onConfigure).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }));
	});

	it("只读者看不到配置入口", () => {
		render(<RolePermissionMatrix canManage={false} onConfigure={vi.fn()} />);
		expect(screen.queryByRole("button", { name: /配置权限/ })).toBeNull();
	});
});
