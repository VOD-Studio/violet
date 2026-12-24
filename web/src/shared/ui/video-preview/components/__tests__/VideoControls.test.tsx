import { fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { expect, it, vi } from "vitest";
import { VideoControls } from "../VideoControls";

const props = () =>
	({
		state: {
			isPlaying: false,
			currentTime: 30,
			duration: 120,
			bufferedEnd: 60,
			volume: 1,
			isMuted: false,
			playbackRate: 1,
			isWaiting: false,
			isEnded: false,
			hasStarted: true,
		},
		videoRef: { current: null },
		compact: false,
		visible: true,
		isFullscreen: false,
		onTogglePlay: vi.fn(),
		onSeek: vi.fn(),
		onScrubbing: vi.fn(),
		onSetVolume: vi.fn(),
		onToggleMute: vi.fn(),
		onSetPlaybackRate: vi.fn(),
		onToggleFullscreen: vi.fn(),
		onMenuOpen: vi.fn(),
	}) satisfies ComponentProps<typeof VideoControls>;

it("播放、静音、结束与全屏状态具有对应的可访问动作", () => {
	const initial = props();
	const { rerender } = render(<VideoControls {...initial} />);
	for (const name of ["播放", "静音", "全屏"]) {
		expect(screen.getByRole("button", { name })).toBeTruthy();
	}

	rerender(
		<VideoControls
			{...initial}
			state={{ ...initial.state, isPlaying: true, isMuted: true }}
			isFullscreen
		/>,
	);
	for (const name of ["暂停", "取消静音", "退出全屏"]) {
		expect(screen.getByRole("button", { name })).toBeTruthy();
	}

	rerender(<VideoControls {...initial} state={{ ...initial.state, isEnded: true }} />);
	expect(screen.getByRole("button", { name: "重播" })).toBeTruthy();
});

it("进度条用键盘和拖动都能调，拖动期间通知外层", () => {
	const initial = props();
	render(<VideoControls {...initial} />);
	const track = screen.getByRole("slider", { name: "播放进度" });
	expect(track.getAttribute("aria-valuetext")).toBe("0:30");
	fireEvent.keyDown(track, { key: "ArrowRight" });
	expect(initial.onSeek).toHaveBeenLastCalledWith(35);
	fireEvent.keyDown(track, { key: "End" });
	expect(initial.onSeek).toHaveBeenLastCalledWith(120);

	track.getBoundingClientRect = () => ({ left: 0, width: 200 }) as DOMRect;
	fireEvent.pointerDown(track, { button: 0, clientX: 50, pointerId: 1 });
	expect(initial.onScrubbing).toHaveBeenLastCalledWith(true);
	expect(initial.onSeek).toHaveBeenLastCalledWith(30);
	fireEvent.pointerMove(track, { clientX: 500, pointerId: 1 });
	expect(initial.onSeek, "拖出边界停在末尾").toHaveBeenLastCalledWith(120);
	fireEvent.pointerUp(track, { pointerId: 1 });
	expect(initial.onScrubbing).toHaveBeenLastCalledWith(false);
});

it("倍速菜单打开时落在当前档位，选完收起", () => {
	const initial = props();
	render(<VideoControls {...initial} />);
	fireEvent.click(screen.getByRole("button", { name: "倍速，当前 1×" }));
	expect(initial.onMenuOpen).toHaveBeenLastCalledWith(true);
	expect(document.activeElement?.textContent).toBe("1×");
	fireEvent.keyDown(document.activeElement as Element, { key: "ArrowRight" });
	expect(document.activeElement?.textContent).toBe("1.25×");
	fireEvent.click(screen.getByRole("menuitemradio", { name: "2×" }));
	expect(initial.onSetPlaybackRate).toHaveBeenCalledWith(2);
	expect(screen.queryByRole("menu")).toBeNull();
});
