import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RoleGrantEditor } from "../RoleGrantEditor";

const mutate = vi.fn();

vi.mock("../../api/queries", () => ({
	useEveryRole: () => ({
		data: [
			{
				id: 2,
				name: "editor",
				description: "编辑",
				user_count: 3,
				permission_codes: ["post:view"],
			},
			{
				id: 1,
				name: "superadmin",
				description: "超级管理员",
				is_builtin: true,
				user_count: 1,
				permission_codes: ["*"],
			},
		],
		isLoading: false,
		isError: false,
	}),
	useUpdateRolePermissions: () => ({ mutate, isPending: false }),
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
					{ id: 11, code: "post:view", name: "查看文章" },
					{ id: 12, code: "post:delete", name: "删除文章" },
				],
			},
			{
				id: 20,
				code: "user",
				name: "用户",
				type: "menu",
				children: [{ id: 21, code: "user:ban", name: "封禁用户" }],
			},
		],
		isLoading: false,
		isError: false,
	}),
}));

const noop = () => {};

describe("RoleGrantEditor 角色与权限", () => {
	beforeEach(() => mutate.mockReset());

	it("左边列出角色和人数，右边是选中角色的授权表", () => {
		render(<RoleGrantEditor canManage onCreate={noop} onEdit={noop} onDelete={noop} />);
		const list = within(screen.getByRole("list", { name: "角色" }));
		expect(list.getByText("3 人")).toBeTruthy();
		expect(
			screen.getByRole("checkbox", { name: "文章查看" }).getAttribute("aria-checked"),
		).toBe("true");
		expect(
			screen.getByRole("checkbox", { name: "文章删除" }).getAttribute("aria-checked"),
		).toBe("false");
		expect(screen.getByRole("checkbox", { name: "封禁用户" })).toBeTruthy();
	});

	it("勾选后出现保存条，保存提交该角色的全部权限码", async () => {
		render(<RoleGrantEditor canManage onCreate={noop} onEdit={noop} onDelete={noop} />);
		await userEvent.click(screen.getByRole("checkbox", { name: "文章删除" }));
		expect(screen.getByText("「编辑」有 1 项权限改动")).toBeTruthy();
		await userEvent.click(screen.getByRole("button", { name: "保存" }));
		expect(mutate).toHaveBeenCalledWith(
			{ id: 2, data: { permission_codes: ["post:view", "post:delete"] } },
			expect.anything(),
		);
	});

	it("点对象名切换整行，点表头切换整列，放弃后回到已保存", async () => {
		render(<RoleGrantEditor canManage onCreate={noop} onEdit={noop} onDelete={noop} />);
		await userEvent.click(screen.getByRole("button", { name: "文章" }));
		expect(screen.getByText("「编辑」有 1 项权限改动")).toBeTruthy();
		await userEvent.click(screen.getByRole("button", { name: "整列：其他" }));
		expect(screen.getByText("「编辑」有 2 项权限改动")).toBeTruthy();
		await userEvent.click(screen.getByRole("button", { name: "放弃" }));
		expect(screen.queryByText(/项权限改动/)).toBeNull();
	});

	it("全权角色锁定，只读者也不能改", async () => {
		const { unmount } = render(
			<RoleGrantEditor canManage onCreate={noop} onEdit={noop} onDelete={noop} />,
		);
		await userEvent.click(screen.getByRole("button", { name: /超级管理员/ }));
		expect(screen.getByText("超级管理员拥有全部权限，不能修改。")).toBeTruthy();
		expect(screen.getByRole("checkbox", { name: "文章删除" }).hasAttribute("disabled")).toBe(
			true,
		);
		unmount();

		render(<RoleGrantEditor canManage={false} onCreate={noop} onEdit={noop} onDelete={noop} />);
		expect(screen.queryByRole("button", { name: "新建角色" })).toBeNull();
		expect(screen.getByRole("checkbox", { name: "文章查看" }).hasAttribute("disabled")).toBe(
			true,
		);
	});
});
