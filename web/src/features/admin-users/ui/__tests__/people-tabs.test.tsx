import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PeopleTabs } from "../PeopleTabs";

const navigate = vi.fn();
let granted = new Set<string>();

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));
vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: (code: string) => granted.has(code),
}));

describe("PeopleTabs 成员与权限页签", () => {
	beforeEach(() => {
		navigate.mockReset();
		granted = new Set(["user:view", "role:view"]);
	});

	it("两个页签都可进时显示切换，并按页签导航", async () => {
		render(<PeopleTabs current="users" />);
		await userEvent.click(screen.getByRole("radio", { name: "角色与权限" }));
		expect(navigate).toHaveBeenCalledWith({ to: "/admin/roles" });
	});

	it("只能进一个页签时不显示切换", () => {
		granted = new Set(["user:view"]);
		const { container } = render(<PeopleTabs current="users" />);
		expect(container.textContent).toBe("");
	});
});
