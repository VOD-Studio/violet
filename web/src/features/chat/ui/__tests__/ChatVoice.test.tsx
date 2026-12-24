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
