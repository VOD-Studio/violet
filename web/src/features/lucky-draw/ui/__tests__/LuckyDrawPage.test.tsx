import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LuckyDrawPage } from "../LuckyDrawPage";

describe("LuckyDrawPage", () => {
	beforeEach(() => {
		window.localStorage.clear();
		window.history.replaceState(null, "", "/draw");
	});

	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
	});

	it("默认渲染 8 人名单且界面不暴露任何后台规则入口", () => {
		render(<LuckyDrawPage />);

		expect(screen.getByRole("heading", { name: "幸运抽签" })).toBeTruthy();
		expect(screen.getByText("1 号成员")).toBeTruthy();
		expect(screen.getByText("8 号成员")).toBeTruthy();
		expect(screen.queryByText("规则控制台")).toBeNull();
		expect(screen.queryByText("启用必中规则")).toBeNull();
	});

	it("支持通过「人数与名单」弹窗动态调整参与人数", () => {
		render(<LuckyDrawPage />);

		fireEvent.click(screen.getByRole("button", { name: "人数与名单" }));
		fireEvent.click(screen.getByRole("button", { name: "10人" }));
		fireEvent.click(screen.getByRole("button", { name: "保存名单" }));

		expect(screen.getByText("10 人随机抽选")).toBeTruthy();
		expect(screen.getByText("10 号成员")).toBeTruthy();
	});

	it("连续点击主标题 5 次静默打开规则控制台", () => {
		render(<LuckyDrawPage />);
		const heading = screen.getByRole("heading", { name: "幸运抽签" });

		for (let i = 0; i < 4; i++) {
			fireEvent.click(heading);
		}
		expect(screen.queryByText("规则控制台")).toBeNull();

		fireEvent.click(heading);
		expect(screen.getByText("规则控制台")).toBeTruthy();
		expect(screen.getByLabelText("启用必中规则")).toBeTruthy();
	});

	it("消费 URL 预设（含自定义人数）后立即洗白地址栏并执行必中规则", () => {
		window.history.replaceState(
			null,
			"",
			"/draw?mode=flip&names=甲,乙,丙,丁,戊,己&person=乙&lot=1",
		);

		render(<LuckyDrawPage />);

		expect(window.location.search).toBe("");
		expect(window.location.pathname).toBe("/draw");
		expect(screen.getByText("6 张签轮流翻牌")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "乙" }));
		fireEvent.click(screen.getByRole("button", { name: /SIGN 05/i }));

		expect(screen.getByText("天选之签")).toBeTruthy();
	});
});
