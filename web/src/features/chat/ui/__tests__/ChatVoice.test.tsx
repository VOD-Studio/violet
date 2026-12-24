import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ChatVoice } from "../ChatVoice";

const wav = (url: string, size = 44 + 32000 * 5) => ({ url, mime_type: "audio/wav", size });

beforeEach(() => {
	vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("cross-origin")));
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

it("开始播放时暂停其他语音，加载失败可重试", () => {
	const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
	const load = vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
	const { container } = render(
		<>
			<ChatVoice media={wav("/a.wav")} text="" />
			<ChatVoice media={wav("/b.wav")} text="" />
		</>,
	);
	const [first, second] = container.querySelectorAll("audio");
	fireEvent.play(first);
	expect(pause.mock.instances).toEqual([second]);
	expect(screen.getByRole("button", { name: "暂停语音" })).toBeTruthy();

	fireEvent.error(second);
	fireEvent.click(screen.getByRole("button", { name: "重新加载语音" }));
	expect(load).toHaveBeenCalledOnce();
});

it("播放时还没出声就换成下载好的整段语音，并接着放", async () => {
	let finish = (_: Response) => {};
	vi.stubGlobal(
		"fetch",
		vi.fn().mockReturnValue(
			new Promise<Response>((resolve) => {
				finish = resolve;
			}),
		),
	);
	vi.stubGlobal(
		"OfflineAudioContext",
		class {
			decodeAudioData = async () => ({
				getChannelData: () => new Float32Array(8000),
				duration: 5,
			});
		},
	);
	vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:voice");
	const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
	let paused = true;
	vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(() => paused);
	const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
		this: HTMLMediaElement,
	) {
		paused = false;
		this.dispatchEvent(new Event("play"));
		return Promise.resolve();
	});
	const { container, unmount } = render(<ChatVoice media={wav("/slow.wav")} text="" />);
	const audio = container.querySelector("audio");
	fireEvent.click(screen.getByRole("button", { name: "播放语音" }));
	const button = screen.getByRole("button", { name: "暂停语音" });
	expect(button.getAttribute("aria-busy")).toBe("true");
	expect(screen.queryByText(/^0:00/)).toBeNull();

	finish(new Response("voice"));
	await waitFor(() => expect(audio?.src).toBe("blob:voice"));
	expect(play).toHaveBeenCalledTimes(2);
	expect(fetch).toHaveBeenCalledOnce();
	if (audio) fireEvent.playing(audio);
	expect(button.getAttribute("aria-busy")).toBeNull();
	unmount();
	expect(revoke).toHaveBeenCalledWith("blob:voice");
});

it("文字默认收起，点按钮才显示；没有文字时不出现按钮", () => {
	const { rerender } = render(
		<ChatVoice media={wav("/text.wav")} text="晚安">
			<p>晚安</p>
		</ChatVoice>,
	);
	const text = screen.getByText("晚安");
	expect(text.closest("[hidden]")).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "显示语音文字" }));
	expect(text.closest("[hidden]")).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "收起语音文字" }));
	expect(text.closest("[hidden]")).toBeTruthy();

	rerender(<ChatVoice media={wav("/text.wav")} text="" />);
	expect(screen.queryByRole("button", { name: /语音文字/ })).toBeNull();
});

it("读不到波形时画圆点，仍能播放；说得越久波形越宽", async () => {
	const { container } = render(
		<>
			<ChatVoice media={wav("/short.wav", 44 + 32000 * 2)} text="" />
			<ChatVoice media={wav("/long.wav", 44 + 32000 * 50)} text="" />
		</>,
	);
	await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
	const [short, long] = [...container.querySelectorAll("path[stroke]")]
		.filter((_, i) => i % 2 === 0)
		.map((path) => path.getAttribute("d")?.split("M").length ?? 0);
	expect(long).toBeGreaterThan(short);
	expect(screen.getAllByRole("button", { name: "播放语音" })).toHaveLength(2);
});
