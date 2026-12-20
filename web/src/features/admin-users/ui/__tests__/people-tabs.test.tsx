import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PeopleTabPanel, PeopleTabs, PeopleTabsList } from "../PeopleTabs";

const navigate = vi.fn();
let granted = new Set<string>();

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));
vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: (code: string) => granted.has(code),
}));
vi.mock("../../api/client", () => ({
	listUsers: () => Promise.resolve({ data: [], pagination: { total: 48 } }),
}));
vi.mock("@features/admin-roles/api/client", () => ({
	listRoles: () => Promise.resolve({ data: [], pagination: { total: 3 } }),
}));

function wrap(node: ReactNode) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

function Page() {
	return (
		<PeopleTabs current="users">
			<PeopleTabsList />
			<PeopleTabPanel current="users">用户表</PeopleTabPanel>
		</PeopleTabs>
	);
}

describe("PeopleTabs 成员与权限页签", () => {
	beforeEach(() => {
		navigate.mockReset();
		granted = new Set(["user:view", "role:view"]);
	});

	it("两个页签都可进时显示下划线页签和数量，切换时导航", async () => {
		wrap(<Page />);
		const roles = screen.getByRole("tab", { name: /角色与权限/ });
		expect(await screen.findByText("48")).toBeTruthy();
		expect(await screen.findByText("3")).toBeTruthy();
		expect(screen.getByRole("tabpanel").textContent).toBe("用户表");
		await userEvent.click(roles);
		expect(navigate).toHaveBeenCalledWith({ to: "/admin/roles" });
	});

	it("只能进一个页签时不显示切换，内容照常显示", () => {
		granted = new Set(["user:view"]);
		wrap(<Page />);
		expect(screen.queryByRole("tab")).toBeNull();
		expect(screen.getByText("用户表")).toBeTruthy();
	});
});
