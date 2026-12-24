import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { VideoPlayer } from "../VideoPlayer";

let paused = true;
beforeEach(() => {
	paused = true;
	vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(() => paused);
	vi.spyOn(HTMLMediaElement.prototype, "duration", "get").mockReturnValue(60);
	vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async function play(
		this: HTMLMediaElement,
	) {
		paused = false;
		fireEvent.play(this);
	});
	vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function pause(
		this: HTMLMediaElement,
	) {
		paused = true;
		fireEvent.pause(this);
	});
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

const setup = (props: Partial<React.ComponentProps<typeof VideoPlayer>> = {}) => {
	const { container } = render(
		<VideoPlayer url="/clip.mp4" name="片段" poster="/poster.jpg" size="compact" {...props} />,
	);
	const video = container.querySelector("video") as HTMLVideoElement;
	const surface = container.querySelector("[data-video-surface]") as HTMLElement;
	surface.getBoundingClientRect = () => ({ left: 0, width: 300 }) as DOMRect;
	fireEvent.loadedMetadata(video);
	return { video, surface };
};

it("没播放时显示时长，点开后等数据时有提示，出画面后撤下", async () => {
	const { video } = setup();
	expect(screen.getByText("1:00")).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "播放" }));
	expect(await screen.findByRole("status", { name: "正在加载视频" })).toBeTruthy();
	fireEvent.playing(video);
	expect(screen.queryByText("1:00", { exact: true })).toBeNull();
	expect(screen.getByRole("button", { name: "暂停" })).toBeTruthy();
});

it("触屏点画面收起控制条，双击右侧前进 10 秒，不会误暂停", () => {
	const { video, surface } = setup();
	fireEvent.click(screen.getByRole("button", { name: "播放" }));
	fireEvent.playing(video);
	const tap = (clientX: number) => {
		fireEvent.pointerDown(surface, { button: 0, pointerType: "touch", clientX });
		fireEvent.pointerUp(surface, { pointerType: "touch", clientX });
		fireEvent.click(surface, { clientX });
	};
	tap(280);
	expect(paused).toBe(false);
	tap(280);
	expect(video.currentTime).toBe(10);
	expect(screen.getByText("前进 10 秒")).toBeTruthy();
	expect(paused).toBe(false);
});

it("按住时两倍速，松开恢复且不当作点击", () => {
	vi.useFakeTimers();
	const { video, surface } = setup();
	fireEvent.click(screen.getByRole("button", { name: "播放" }));
	fireEvent.playing(video);
	fireEvent.pointerDown(surface, { button: 0, pointerType: "mouse" });
	act(() => vi.advanceTimersByTime(500));
	expect(video.playbackRate).toBe(2);
	fireEvent.pointerUp(surface);
	fireEvent.click(surface);
	expect(video.playbackRate).toBe(1);
	expect(paused).toBe(false);
});

it("放大时暂停小窗口，并交出位置供大窗口接着放", () => {
	const onExpand = vi.fn();
	const { video } = setup({ onExpand });
	fireEvent.click(screen.getByRole("button", { name: "播放" }));
	fireEvent.playing(video);
	video.currentTime = 12;
	fireEvent.click(screen.getByRole("button", { name: "放大查看视频" }));
	expect(paused).toBe(true);
	expect(onExpand).toHaveBeenCalledWith(expect.objectContaining({ time: 12, playing: true }));
	act(() => onExpand.mock.lastCall?.[0].resume(30, false));
	expect(video.currentTime).toBe(30);
	expect(paused, "大窗口里停着，小窗口也停着").toBe(true);
	act(() => onExpand.mock.lastCall?.[0].resume(40, true));
	expect(video.currentTime).toBe(40);
	expect(paused).toBe(false);
});

it("停着放大时不接着放，还没放过的放大后直接放", () => {
	const onExpand = vi.fn();
	const { video } = setup({ onExpand });
	const expand = () => fireEvent.click(screen.getByRole("button", { name: "放大查看视频" }));
	expand();
	expect(onExpand).toHaveBeenLastCalledWith(expect.objectContaining({ playing: true }));
	fireEvent.click(screen.getByRole("button", { name: "播放" }));
	fireEvent.playing(video);
	act(() => video.pause());
	expand();
	expect(onExpand).toHaveBeenLastCalledWith(expect.objectContaining({ playing: false }));
});

it("浏览器不支持的格式给出下载，网络失败可以重试", () => {
	const { video } = setup();
	Object.defineProperty(video, "error", { configurable: true, value: { code: 4 } });
	fireEvent.error(video);
	expect(screen.getByRole("link", { name: "下载" }).getAttribute("download")).toBe("片段");
	Object.defineProperty(video, "error", { configurable: true, value: { code: 2 } });
	fireEvent.error(video);
	expect(screen.getByRole("button", { name: "重试" })).toBeTruthy();
});
