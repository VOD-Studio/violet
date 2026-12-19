import * as requestModule from "@shared/api/request";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as drawApi from "../../api/client";
import { createDefaultSettings } from "../../model/engine";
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

	it("默认渲染拆卡包风格且界面不暴露任何后台规则入口", () => {
		render(<LuckyDrawPage />);

		expect(screen.getByRole("heading", { name: "幸运抽签" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "开始抽签" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "向右滑动或点击撕开卡包" })).toBeTruthy();
		expect(screen.queryByText("规则控制台")).toBeNull();
		expect(screen.queryByText("启用必中规则")).toBeNull();
	});

	it("支持通过「名单」弹窗动态调整参与人数并在极简模式展示全部成员", () => {
		render(<LuckyDrawPage />);

		fireEvent.click(screen.getByRole("button", { name: "名单" }));
		fireEvent.click(screen.getByRole("button", { name: "10人" }));
		fireEvent.click(screen.getByRole("button", { name: "保存名单" }));

		expect(screen.getByText("10 人随机抽选")).toBeTruthy();

		// 切到极简风格验证 10 位成员完整展示
		fireEvent.click(screen.getByRole("radio", { name: "极简" }));
		expect(screen.getByText("10 号成员")).toBeTruthy();
	});

	it("顶栏将「音效」与「重置」成组置于最右侧且「名单」按钮命名简洁", () => {
		render(<LuckyDrawPage />);
		const rosterBtn = screen.getByRole("button", { name: "名单" });
		const soundBtn = screen.getByRole("button", { name: "音效" });
		const resetBtn = screen.getByRole("button", { name: "重置" });

		// 音效与重置在同一右对齐分组内，紧邻且位于名单之后
		expect(soundBtn.parentElement).toBe(resetBtn.parentElement);
		expect(
			rosterBtn.compareDocumentPosition(soundBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		expect(
			soundBtn.compareDocumentPosition(resetBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});

	it("通过服务端短链加载「第 1 轮指定必中」配置：首轮必中目标，第 2 轮恢复随机不重复锁定同一人", async () => {
		vi.useFakeTimers();
		const presetSettings = createDefaultSettings(7);
		const names = ["董俊智", "沈小龙", "施欣", "王金霞", "唐家兴", "谢丽薇", "赵家豪"];
		presetSettings.participants = presetSettings.participants.map((p, idx) => ({
			...p,
			name: names[idx],
		}));
		presetSettings.style = "pack";
		presetSettings.drawFlow = "auto";
		presetSettings.allowRepeatSingle = true;
		presetSettings.rig.enabled = true;
		presetSettings.rig.singleTargetId = "p-1";
		presetSettings.rig.singleTrigger = "round";
		presetSettings.rig.singleTriggerRound = 1;

		const fetchSpy = vi.spyOn(drawApi, "fetchDrawPreset").mockResolvedValue({
			code: "k8m2x9",
			payload: presetSettings,
			expires_at: "2027-01-18T00:00:00Z",
		});
		// 让第 2 轮随机结果稳定指向第 3 位（施欣），确保与目标（董俊智）区分
		vi.spyOn(Math, "random").mockReturnValue(0.35);

		render(<LuckyDrawPage presetCode="k8m2x9" />);
		await act(async () => {
			await Promise.resolve();
		});

		expect(fetchSpy).toHaveBeenCalledWith("k8m2x9", expect.any(AbortSignal));
		expect(screen.getByText("7 人随机抽选")).toBeTruthy();

		// 第 1 轮：必中董俊智
		fireEvent.click(screen.getByRole("button", { name: "开始抽签" }));
		await act(async () => {
			await vi.advanceTimersByTimeAsync(1100);
		});
		await act(async () => {
			await vi.advanceTimersByTimeAsync(3200);
		});
		expect(screen.getAllByText("董俊智").length).toBeGreaterThanOrEqual(1);

		// 点击「再抽一包」进入第 2 轮：应恢复随机抽中施欣，不再一直显示董俊智
		fireEvent.click(screen.getByRole("button", { name: "再抽一包" }));
		fireEvent.click(screen.getByRole("button", { name: "再抽一包" }));
		await act(async () => {
			await vi.advanceTimersByTimeAsync(1100);
		});
		await act(async () => {
			await vi.advanceTimersByTimeAsync(3200);
		});
		expect(screen.getAllByText("施欣").length).toBeGreaterThanOrEqual(1);
		vi.useRealTimers();
	});

	it("移动端长按「名单」按钮静默打开规则控制台且不误开名单弹窗", async () => {
		vi.useFakeTimers();
		render(<LuckyDrawPage />);
		const rosterBtn = screen.getByRole("button", { name: "名单" });

		fireEvent.pointerDown(rosterBtn);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(800);
		});
		fireEvent.pointerUp(rosterBtn);
		fireEvent.click(rosterBtn);

		expect(screen.getByText("规则控制台")).toBeTruthy();
		expect(screen.queryByText("保存名单")).toBeNull();
		vi.useRealTimers();
	});

	it("短链预设加载失败时明确提示错误，不静默回退到本机旧名单开抽", async () => {
		window.history.replaceState(null, "", "/draw/dead99");
		vi.spyOn(drawApi, "fetchDrawPreset").mockRejectedValue({ status: 404 });

		render(<LuckyDrawPage presetCode="dead99" />);
		await act(async () => {
			await Promise.resolve();
		});

		expect(screen.getByText("该抽签短链不存在或已过期，未能加载分享配置。")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "开始抽签" })).toBeNull();

		fireEvent.click(screen.getByRole("button", { name: "进入本地抽签页" }));
		expect(window.location.pathname).toBe("/draw");
		expect(screen.getByRole("button", { name: "开始抽签" })).toBeTruthy();
	});

	it("createDrawPreset 在匿名页面先引导获取 CSRF Token 再提交短链创建请求", async () => {
		const callOrder: string[] = [];
		const csrfSpy = vi.spyOn(requestModule, "ensureCSRFToken").mockImplementation(async () => {
			callOrder.push("csrf");
		});
		const postSpy = vi.spyOn(requestModule, "apiPost").mockImplementation(async () => {
			callOrder.push("post");
			return { code: "k8m2x9", expires_at: "2027-01-18T00:00:00Z" };
		});

		const settings = createDefaultSettings(4);
		const result = await drawApi.createDrawPreset(settings);

		expect(result.code).toBe("k8m2x9");
		expect(csrfSpy).toHaveBeenCalledTimes(1);
		expect(postSpy).toHaveBeenCalledWith(
			"/draw-presets",
			{ payload: settings },
			{ __skipAuthDialog: true },
		);
		expect(callOrder).toEqual(["csrf", "post"]);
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

	it("消费 URL 预设（极简翻牌模式与自定义人数）后立即洗白地址栏并执行必中规则", () => {
		window.history.replaceState(
			null,
			"",
			"/draw?mode=flip&style=minimal&names=甲,乙,丙,丁,戊,己&person=甲&lot=1",
		);

		render(<LuckyDrawPage />);

		expect(window.location.search).toBe("");
		expect(window.location.pathname).toBe("/draw");
		expect(screen.getByText("6 张签轮流翻牌")).toBeTruthy();
		// 精简单行下拉选择当前翻牌者，不再与签牌网格重复平铺大块成员按钮
		expect(screen.getByLabelText("选择当前翻牌者")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: /SIGN 05/i }));

		expect(screen.getByText("天选之签")).toBeTruthy();
	});

	it("拆卡包自动抽卡模式（flow=auto）：点击「开始抽签」自动撕包、3D 翻卡并定格必中评级卡", async () => {
		vi.useFakeTimers();
		window.history.replaceState(
			null,
			"",
			"/draw?mode=single&style=pack&flow=auto&names=甲,乙,丙,丁&target=丙",
		);

		render(<LuckyDrawPage />);

		fireEvent.click(screen.getByRole("button", { name: "开始抽签" }));
		// 阶段 1：自动物理撕包并滑落袋身（约 0.9s）
		await act(async () => {
			await vi.advanceTimersByTimeAsync(1100);
		});
		// 阶段 2：120fps 3D 扇形卡堆自动弧线翻切直至压轴中签卡装入评级壳（约 2.5s）
		await act(async () => {
			await vi.advanceTimersByTimeAsync(3200);
		});

		expect(screen.getByRole("button", { name: "再抽一包" })).toBeTruthy();
		expect(screen.getAllByText("SELECTED · SSR").length).toBeGreaterThanOrEqual(1);
		expect(screen.getAllByText("丙").length).toBeGreaterThanOrEqual(1);
		vi.useRealTimers();
	});

	it("拆卡包手动抽卡模式（flow=manual）：撕包后停留在 3D 扇形卡堆供逐张翻切", async () => {
		vi.useFakeTimers();
		window.history.replaceState(
			null,
			"",
			"/draw?mode=single&style=pack&flow=manual&names=甲,乙,丙&target=丙",
		);

		render(<LuckyDrawPage />);

		fireEvent.click(screen.getByRole("button", { name: "开始抽签" }));
		await act(async () => {
			await vi.advanceTimersByTimeAsync(1100);
		});

		// 3 人池含 2 张陪跑卡 + 1 张压轴中签卡，手动模式下不会自动跳到评级壳
		const nextBtn = screen.getByRole("button", { name: /翻开下一张（剩 2 张）/ });
		expect(nextBtn).toBeTruthy();

		fireEvent.click(nextBtn);
		fireEvent.click(screen.getByRole("button", { name: /翻开下一张（剩 1 张）/ }));

		// 翻出压轴卡后短暂停顿装入 3D 评级壳
		await act(async () => {
			await vi.advanceTimersByTimeAsync(600);
		});

		expect(screen.getByRole("button", { name: "再抽一包" })).toBeTruthy();
		expect(screen.getAllByText("丙").length).toBeGreaterThanOrEqual(1);
		vi.useRealTimers();
	});
});
