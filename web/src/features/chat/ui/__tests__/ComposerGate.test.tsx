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

it("一小时以内逐秒倒数，读屏听到的文字不变", () => {
	render(<SilenceCountdown until="2026-12-30T08:01:30Z" />);
	expect(screen.getByText("还剩 1 分 30 秒")).toBeTruthy();
	act(() => vi.advanceTimersByTime(2000));
	expect(screen.getByText("还剩 1 分 28 秒")).toBeTruthy();
	expect(screen.getByText("约 2 分钟后解除")).toBeTruthy();
});

it("更久的禁言只写大致时间", () => {
	render(<SilenceCountdown until="2027-01-05T08:00:00Z" />);
	expect(screen.getByText("还剩 6 天")).toBeTruthy();
});

it("一直开着会话，进入最后一小时时开始倒数", () => {
	render(<SilenceCountdown until="2026-12-30T09:01:00Z" />);
	expect(screen.getByText("还剩 1 小时")).toBeTruthy();
	act(() => vi.advanceTimersByTime(120_000));
	expect(screen.getByText("还剩 59 分 00 秒")).toBeTruthy();
});
