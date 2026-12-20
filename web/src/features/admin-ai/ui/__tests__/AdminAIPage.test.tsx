import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ navigate: vi.fn() }));
const perms = vi.hoisted(() => ({ codes: new Set<string>() }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => nav.navigate }));
vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: (code: string) => perms.codes.has(code),
}));
vi.mock("@features/admin-layout/ui/PageShell", () => ({
	PageShell: ({
		title,
		action,
		sticky,
		children,
	}: {
		title: string;
		action?: ReactNode;
		sticky?: ReactNode;
		children: ReactNode;
	}) => (
		<div>
			<h1>{title}</h1>
			{action}
			{sticky}
			{children}
		</div>
	),
}));
vi.mock("@features/persona-editor/api/queries", () => ({
	useAdminPersonas: () => ({ data: { data: [], pagination: { total: 3 } } }),
}));
vi.mock("@features/persona-editor/api/mutations", () => ({
	useCreatePersona: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@features/admin-bots/api/queries", () => ({
	useBots: () => ({ data: { data: [], pagination: { total: 4 } } }),
}));
vi.mock("@features/admin-bots/ui/CreateBotDialog", () => ({ CreateBotDialog: () => null }));
vi.mock("../PersonaPane", () => ({ PersonaPane: () => <p>人设面板</p> }));
vi.mock("../BotPane", () => ({ BotPane: () => <p>Bot 面板</p> }));

import { AdminAIPage } from "../AdminAIPage";

beforeEach(() => nav.navigate.mockReset());
afterEach(cleanup);

describe("AdminAIPage", () => {
	it("两项权限都有时显示带计数的页签，主操作随页签变化", () => {
		perms.codes = new Set(["persona:view", "persona:manage", "chat:bot-manage"]);
		render(<AdminAIPage tab="personas" />);
		expect(screen.getByText("人设面板")).toBeTruthy();
		expect(screen.getByRole("button", { name: "新建人设档案" })).toBeTruthy();
		fireEvent.click(screen.getByRole("radio", { name: "聊天 Bot 4" }));
		expect(nav.navigate).toHaveBeenCalledWith({ to: "/admin/chat-bots" });
		cleanup();

		render(<AdminAIPage tab="bots" />);
		expect(screen.getByText("Bot 面板")).toBeTruthy();
		expect(screen.getByRole("button", { name: "注册 Bot" })).toBeTruthy();
		expect(screen.getByRole("radio", { name: "人设档案 3" })).toBeTruthy();
	});

	it("只有人设权限时看不到 Bot 页签和凭据入口", () => {
		perms.codes = new Set(["persona:view"]);
		render(<AdminAIPage tab="bots" />);
		expect(screen.getByText("人设面板")).toBeTruthy();
		expect(screen.queryByRole("radio")).toBeNull();
		expect(screen.queryByRole("button", { name: "注册 Bot" })).toBeNull();
		expect(screen.queryByRole("button", { name: "新建人设档案" })).toBeNull();
	});
});
