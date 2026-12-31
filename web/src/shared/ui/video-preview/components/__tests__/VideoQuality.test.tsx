import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { VideoSource } from "../../types/video-preview-types";
import { rememberVideoPreference } from "../../utils/video-source";
import { VideoPlayer } from "../VideoPlayer";

const sources: VideoSource[] = [
	{ id: "1080p", label: "1080p", side: 1080, bitrate: 3e6, url: "/1080.mp4", detail: "9 MB" },
	{ id: "720p", label: "720p", side: 720, bitrate: 1.4e6, url: "/720.mp4", detail: "4 MB" },
	{ id: "480p", label: "480p", side: 480, bitrate: 0.7e6 },
];

let paused = true;
beforeEach(() => {
	paused = true;
	const media = HTMLMediaElement.prototype;
	vi.spyOn(media, "paused", "get").mockImplementation(() => paused);
	vi.spyOn(media, "duration", "get").mockReturnValue(60);
	vi.spyOn(media, "play").mockImplementation(async function play(this: HTMLMediaElement) {
		paused = false;
		fireEvent.play(this);
	});
	vi.spyOn(media, "pause").mockImplementation(function pause(this: HTMLMediaElement) {
		paused = true;
		fireEvent.pause(this);
	});
});
afterEach(() => {
	rememberVideoPreference("auto");
	vi.useRealTimers();
	vi.restoreAllMocks();
});

const setup = (props: Partial<React.ComponentProps<typeof VideoPlayer>> = {}) => {
	const { container } = render(<VideoPlayer url="/1080.mp4" sources={sources} {...props} />);
	const video = container.querySelector("video") as HTMLVideoElement;
	fireEvent.loadedMetadata(video);
	return { video, src: () => video.getAttribute("src")?.split("#")[0] };
};
/** 浏览器换地址后：进度清零、暂停，再报告新的元数据。 */
const load = (video: HTMLVideoElement) => {
	paused = true;
	video.currentTime = 0;
	fireEvent.timeUpdate(video);
	fireEvent.loadedMetadata(video);
};
const choose = (name: RegExp) => {
	fireEvent.click(screen.getByRole("button", { name: /^清晰度/ }));
	fireEvent.click(screen.getByRole("menuitemradio", { name }));
};

it("自动按网速挑，菜单里说明现在是哪一档，没传完的不能选", () => {
	const { src } = setup();
	expect(src()).toBe("/720.mp4");
	fireEvent.click(screen.getByRole("button", { name: "清晰度，现在自动，720p" }));
	expect(screen.getByRole("menuitemradio", { name: /自动/ }).textContent).toBe("自动现在 720p");
	const pending = screen.getByRole<HTMLButtonElement>("menuitemradio", { name: /480p还在传/ });
	expect(pending.disabled).toBe(true);
});

it("换清晰度后从原来的位置接着放，下个视频也用这一档", async () => {
	const { video, src } = setup();
	fireEvent.click(screen.getAllByRole("button", { name: "播放" })[0]);
	fireEvent.playing(video);
	video.currentTime = 12;
	fireEvent.timeUpdate(video);
	choose(/1080p/);
	expect(src()).toBe("/1080.mp4");
	paused = true;
	video.currentTime = 0;
	fireEvent.timeUpdate(video);
	expect(screen.getByText("0:12")).toBeTruthy();
	fireEvent.loadedMetadata(video);
	expect(video.currentTime).toBe(12);
	expect(paused).toBe(false);
	fireEvent.playing(video);
	expect(screen.getByRole("button", { name: "清晰度，现在 1080p" })).toBeTruthy();

	const next = setup();
	expect(next.src()).toBe("/1080.mp4");
});

it("换不过去时回到原来那一档并说明，不记住打不开的", () => {
	const { video, src } = setup();
	video.currentTime = 5;
	fireEvent.timeUpdate(video);
	choose(/1080p/);
	fireEvent.error(video);
	expect(src()).toBe("/720.mp4");
	expect(screen.getByText("1080p 打不开，接着放 720p")).toBeTruthy();
	load(video);
	expect(video.currentTime).toBe(5);
	expect(screen.queryByRole("alert")).toBeNull();
	expect(localStorage.getItem("violet:video-quality")).toBeNull();
});

it("读到信息后才放不出来也能退回，已经放起来的不退", () => {
	const { video, src } = setup();
	fireEvent.canPlay(video);
	video.currentTime = 5;
	fireEvent.timeUpdate(video);
	choose(/1080p/);
	load(video);
	expect(video.currentTime).toBe(5);
	fireEvent.error(video);
	expect(src()).toBe("/720.mp4");
	load(video);
	expect(video.currentTime).toBe(5);
	fireEvent.canPlay(video);
	fireEvent.error(video);
	expect(src()).toBe("/720.mp4");
	expect(screen.getByRole("alert")).toBeTruthy();
});

it("自动播放卡住时降一档，自己选的不动", () => {
	vi.useFakeTimers();
	const ready = sources.map((source) => ({ ...source, url: `/${source.id}.mp4` }));
	const { video, src } = setup({ sources: ready });
	const stall = () => {
		fireEvent.click(screen.getAllByRole("button", { name: "播放" })[0]);
		fireEvent.playing(video);
		fireEvent.waiting(video);
		act(() => vi.advanceTimersByTime(1600));
	};
	stall();
	expect(src()).toBe("/480p.mp4");
	load(video);
	fireEvent.pause(video);
	choose(/1080p/);
	load(video);
	fireEvent.playing(video);
	fireEvent.waiting(video);
	act(() => vi.advanceTimersByTime(1600));
	expect(src()).toBe("/1080p.mp4");
});

it("消息里的小窗口和只有一档的视频没有按钮", () => {
	setup({ size: "compact" });
	setup({ sources: sources.slice(0, 1) });
	expect(screen.queryByRole("button", { name: /^清晰度/ })).toBeNull();
});
