import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MofuPreview } from "./MofuPreview";

vi.mock("@tanstack/react-router", async (original) => ({
	...(await original<object>()),
	Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
	useHydrated: () => true,
}));

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

const show = (showThinking: boolean) =>
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MofuPreview
				name="Mofu"
				avatarURL=""
				enabled
				showThinking={showThinking}
				expandThinking={false}
			/>
		</QueryClientProvider>,
	);

it("从头放一遍依次是想、看文章、写完，放的时候不能再点", () => {
	vi.useFakeTimers();
	show(true);
	const play = screen.getByRole("button", { name: "从头放一遍" });
	expect(screen.queryByText("正在想")).toBeNull();
	fireEvent.click(play);
	expect(screen.getByText("正在想")).toBeTruthy();
	expect(play).toHaveProperty("disabled", true);
	expect(screen.getByText("再倒推出门的时间。", { exact: false })).toBeTruthy();
	act(() => void vi.advanceTimersByTime(2600));
	expect(screen.getByText("正在看")).toBeTruthy();
	for (let i = 0; i < 60; i++) act(() => void vi.advanceTimersByTime(300));
	expect(screen.getByText("雾一般 8 点半左右散", { exact: false })).toBeTruthy();
	expect(play).toHaveProperty("disabled", false);
});

it("关掉显示思考时只写正在想，不露出想了什么", () => {
	vi.useFakeTimers();
	show(false);
	fireEvent.click(screen.getByRole("button", { name: "从头放一遍" }));
	expect(screen.getByText("正在想")).toBeTruthy();
	expect(screen.queryByText("再倒推出门的时间。", { exact: false })).toBeNull();
});
