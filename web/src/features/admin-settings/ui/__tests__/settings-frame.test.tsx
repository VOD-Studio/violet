import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { findSettingsCategory } from "../../model/categories";
import { SettingsFrame } from "../SettingsFrame";

const navigate = vi.fn();
let pathname = "/admin/settings/general";
let granted = new Set<string>();

vi.mock("@tanstack/react-router", () => ({
	Link: ({ children, to, ...rest }: { children: ReactNode; to: string }) => (
		<a href={to} {...rest}>
			{children}
		</a>
	),
	useLocation: () => ({ pathname }),
	useNavigate: () => navigate,
}));
vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: (code: string) => granted.has(code),
}));

describe("SettingsFrame 设置分类", () => {
	beforeEach(() => {
		navigate.mockReset();
		pathname = "/admin/settings/general";
		granted = new Set(["settings:view", "presence:view", "mcp:manage-tokens"]);
	});

	it("左侧列出八个分类，当前分类高亮，多页分类显示页签", async () => {
		render(
			<SettingsFrame>
				<form aria-label="表单" />
			</SettingsFrame>,
		);
		const nav = screen.getByRole("navigation", { name: "设置分类" });
		expect(nav.textContent).toBe(
			"基础关于页登录与 GitHubAI 模型图片与上传代码运行与限流实时状态MCP 接入",
		);
		expect(screen.getByRole("link", { name: "基础" }).getAttribute("aria-current")).toBe(
			"page",
		);
		expect(screen.getByRole("link", { name: "实时状态" }).getAttribute("href")).toBe(
			"/admin/presence",
		);
		await userEvent.click(screen.getByRole("radio", { name: "季节与装饰" }));
		expect(navigate).toHaveBeenCalledWith({ to: "/admin/settings/window" });
	});

	it("单页分类不显示页签，没有权限的分类不出现", () => {
		pathname = "/admin/settings/llm";
		granted = new Set(["settings:view"]);
		render(
			<SettingsFrame>
				<div />
			</SettingsFrame>,
		);
		expect(screen.queryByRole("radiogroup")).toBeNull();
		expect(screen.queryByRole("link", { name: "MCP 接入" })).toBeNull();
	});

	it("旧书签路径能找到所属分类", () => {
		expect(findSettingsCategory("/admin/settings/rate-limit/")?.label).toBe("代码运行与限流");
		expect(findSettingsCategory("/admin/settings/github")?.label).toBe("登录与 GitHub");
		expect(findSettingsCategory("/admin/mcp")?.label).toBe("MCP 接入");
	});
});
