import { render, screen, within } from "@testing-library/react";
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

	it("左侧按三组列出十二个分类，当前分类高亮，分类里不再有页签", () => {
		render(
			<SettingsFrame>
				<form aria-label="表单" />
			</SettingsFrame>,
		);
		const nav = screen.getByRole("navigation", { name: "设置分类" });
		expect(
			within(nav)
				.getAllByRole("heading")
				.map((h) => h.textContent),
		).toEqual(["站点", "账号与接入", "运行参数"]);
		expect(
			within(nav)
				.getAllByRole("link")
				.map((a) => a.textContent),
		).toEqual([
			"站点信息",
			"内容与评论",
			"关于页",
			"登录与注册",
			"GitHub 同步",
			"AI 模型",
			"站长此刻",
			"MCP 接入",
			"智能助手",
			"图片与上传",
			"代码运行",
			"请求限流",
		]);
		expect(screen.getByRole("link", { name: "站点信息" }).getAttribute("aria-current")).toBe(
			"page",
		);
		expect(screen.getByRole("link", { name: "站长此刻" }).getAttribute("href")).toBe(
			"/admin/presence",
		);
		expect(screen.queryByRole("radiogroup")).toBeNull();
	});

	it("旧地址并进新分类后仍高亮所属分类", () => {
		pathname = "/admin/settings/upload-queue";
		render(
			<SettingsFrame>
				<div />
			</SettingsFrame>,
		);
		expect(screen.getByRole("link", { name: "图片与上传" }).getAttribute("aria-current")).toBe(
			"page",
		);
	});

	it("没有权限的分类不出现", () => {
		pathname = "/admin/settings/llm";
		granted = new Set(["settings:view"]);
		render(
			<SettingsFrame>
				<div />
			</SettingsFrame>,
		);
		expect(screen.queryByRole("link", { name: "MCP 接入" })).toBeNull();
		expect(screen.queryByRole("link", { name: "站长此刻" })).toBeNull();
	});

	it("旧书签路径能找到所属分类", () => {
		expect(findSettingsCategory("/admin/settings/rate-limit/")?.label).toBe("请求限流");
		expect(findSettingsCategory("/admin/settings/github")?.label).toBe("GitHub 同步");
		expect(findSettingsCategory("/admin/settings/about")?.label).toBe("关于页");
		expect(findSettingsCategory("/admin/mcp")?.label).toBe("MCP 接入");
	});
});
