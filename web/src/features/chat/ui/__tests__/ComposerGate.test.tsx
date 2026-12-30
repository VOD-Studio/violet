import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SilenceCountdown } from "../ComposerGate";

beforeEach(() => {
	vi.useFakeTimers({ now: new Date("2026-12-30T08:00:00Z") });
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

it("一天以内逐秒倒数，读屏听到的文字不变", () => {
	render(<SilenceCountdown until="2026-12-30T08:01:30Z" />);
	expect(screen.getByText("1:30 后解除")).toBeTruthy();
	act(() => vi.advanceTimersByTime(2000));
	expect(screen.getByText("1:28 后解除")).toBeTruthy();
	expect(screen.getByText("约 2 分钟后解除")).toBeTruthy();
});

it("更久的禁言只写大致时间", () => {
	const { container } = render(<SilenceCountdown until="2027-01-05T08:00:00Z" />);
	expect(container.textContent).toMatch(/天后解除$/);
});

it("一直开着会话，进入最后一天时开始倒数", () => {
	render(<SilenceCountdown until="2026-12-31T08:01:00Z" />);
	expect(screen.queryByText(/^\d.*后解除$/)).toBeNull();
	act(() => vi.advanceTimersByTime(120_000));
	expect(screen.getByText("23:59:00 后解除")).toBeTruthy();
});
