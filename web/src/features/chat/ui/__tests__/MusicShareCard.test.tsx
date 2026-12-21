import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MusicShareCard } from "../MusicShareCard";

const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({
	toast: {
		error: toastError,
	},
}));

const playback = vi.hoisted(() => ({
	state: {
		current: null as { id: string } | null,
		playing: false,
		duration: 0,
		error: null as { message: string } | null,
	},
	hasSource: vi.fn(() => true),
	playTrack: vi.fn(async (_id: string) => {}),
	pause: vi.fn(),
	listener: undefined as (() => void) | undefined,
	unsubscribe: vi.fn(),
}));
vi.mock("@violetjs/kite-player", () => ({
	getPlayer: () => ({
		...playback,
		subscribe: (listener: () => void) => {
			playback.listener = listener;
			return playback.unsubscribe;
		},
	}),
}));
const song = {
	track_id: "347230",
	title: "雨の日",
	artists: ["歌手"],
	duration_ms: 297000,
	cover_url: "",
};
beforeEach(() => {
	vi.clearAllMocks();
	playback.state = { current: null, playing: false, duration: 0, error: null };
	playback.playTrack.mockResolvedValue(undefined);
	playback.hasSource.mockReturnValue(true);
});
afterEach(cleanup);

it("按歌曲 ID 交给站点播放器，其他入口的播放状态也同步到卡片", async () => {
	render(<MusicShareCard song={song} />);
	fireEvent.click(screen.getByRole("button", { name: "播放 雨の日" }));
	await waitFor(() => expect(playback.playTrack).toHaveBeenCalledWith("347230"));
	act(() => {
		playback.state.current = { id: "347230" };
		playback.state.playing = true;
		playback.listener?.();
	});
	fireEvent.click(screen.getByRole("button", { name: "暂停 雨の日" }));
	expect(playback.pause).toHaveBeenCalledOnce();
	act(() => {
		playback.state.current = { id: "other" };
		playback.listener?.();
	});
	expect(screen.getByRole("button", { name: "播放 雨の日" }).getAttribute("aria-pressed")).toBe(
		"false",
	);
});

it("播放失败通过轻提示报错，不在卡片内渲染错误文案并允许重试", async () => {
	playback.playTrack.mockRejectedValueOnce(new Error("该歌曲暂无播放权限"));
	render(<MusicShareCard song={song} />);
	fireEvent.click(screen.getByRole("button", { name: "播放 雨の日" }));
	await waitFor(() => expect(toastError).toHaveBeenCalledWith("该歌曲暂无播放权限"));
	expect(screen.queryByRole("alert")).toBeNull();
	expect(screen.getByText("歌手 · 4:57")).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "播放 雨の日" }));
	await waitFor(() => expect(playback.playTrack).toHaveBeenCalledTimes(2));
});

it("播放器未装配时不留下永远等待的加载状态且通过轻提示告知", () => {
	playback.hasSource.mockReturnValue(false);
	render(<MusicShareCard song={song} />);
	fireEvent.click(screen.getByRole("button", { name: "播放 雨の日" }));
	expect(toastError).toHaveBeenCalledWith("播放器尚未就绪，请稍后重试");
	expect(screen.queryByRole("alert")).toBeNull();
	expect(playback.playTrack).not.toHaveBeenCalled();
});

it("点击卡片主体播放并派发全屏播放器展开事件", async () => {
	const kiteHost = document.createElement("kite-player");
	document.body.appendChild(kiteHost);
	const onOpen = vi.fn();
	window.addEventListener("kite-player:open", onOpen);
	try {
		render(<MusicShareCard song={song} />);
		fireEvent.click(screen.getByRole("button", { name: "全屏播放 雨の日" }));
		await waitFor(() => expect(playback.playTrack).toHaveBeenCalledWith("347230"));
		await waitFor(() => expect(onOpen).toHaveBeenCalledOnce());
		const detail = (onOpen.mock.calls[0][0] as CustomEvent).detail;
		expect(detail).toEqual({ view: "lyrics", immersive: true });
	} finally {
		window.removeEventListener("kite-player:open", onOpen);
		kiteHost.remove();
	}
});

it("恢复已选中但暂停的曲目失败时同样捕获错误并轻提示", async () => {
	playback.state = { current: { id: "347230" }, playing: false, duration: 297, error: null };
	playback.playTrack.mockRejectedValueOnce(new Error("恢复播放失败"));
	render(<MusicShareCard song={song} />);
	fireEvent.click(screen.getByRole("button", { name: "播放 雨の日" }));
	await waitFor(() => expect(toastError).toHaveBeenCalledWith("恢复播放失败"));
});
