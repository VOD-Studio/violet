import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MAX_VOICE_SECONDS, useVoiceRecorder } from "../use-voice-recorder";

const wav = new File(["wav"], "voice.wav", { type: "audio/wav" });
vi.mock("../../lib/voice-wav", () => ({ recordingToWav: vi.fn(async () => wav) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const stopTrack = vi.fn();
const getUserMedia = vi.fn();

class FakeRecorder {
	state = "inactive";
	mimeType = "audio/webm";
	ondataavailable?: (event: { data: Blob }) => void;
	onstop?: () => void;
	start() {
		this.state = "recording";
	}
	stop() {
		this.state = "inactive";
		this.ondataavailable?.({ data: new Blob(["x"]) });
		this.onstop?.();
	}
}

beforeEach(() => {
	stopTrack.mockReset();
	getUserMedia.mockReset().mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] });
	vi.stubGlobal("MediaRecorder", FakeRecorder);
	vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

function setup() {
	const onRecorded = vi.fn();
	const hook = renderHook(({ room }) => useVoiceRecorder(room, onRecorded), {
		initialProps: { room: "a" },
	});
	return { ...hook, onRecorded };
}

it("录完交出文件并关闭麦克风", async () => {
	const { result, onRecorded } = setup();
	await act(async () => result.current.start());
	expect(result.current.status).toBe("recording");
	await act(async () => result.current.finish());
	await waitFor(() => expect(result.current.status).toBe("idle"));
	expect(onRecorded).toHaveBeenCalledExactlyOnceWith(wav);
	expect(stopTrack).toHaveBeenCalledOnce();
});

it("取消或切换会话时丢弃录音", async () => {
	const { result, rerender, onRecorded } = setup();
	await act(async () => result.current.start());
	await act(async () => result.current.cancel());
	await act(async () => result.current.start());
	await act(async () => rerender({ room: "b" }));
	expect(result.current.status).toBe("idle");
	expect(stopTrack).toHaveBeenCalledTimes(2);
	expect(onRecorded).not.toHaveBeenCalled();
});

it("授权期间取消不会留下打开的麦克风", async () => {
	let allow: (stream: unknown) => void = () => {};
	getUserMedia.mockReturnValue(new Promise((resolve) => (allow = resolve)));
	const { result } = setup();
	act(() => void result.current.start());
	act(() => result.current.cancel());
	await act(async () => allow({ getTracks: () => [{ stop: stopTrack }] }));
	expect(stopTrack).toHaveBeenCalledOnce();
	expect(result.current.status).toBe("idle");
});

it("到达上限自动结束", async () => {
	vi.useFakeTimers();
	const { result, onRecorded } = setup();
	await act(async () => result.current.start());
	await act(async () => vi.advanceTimersByTime(MAX_VOICE_SECONDS * 1000 + 300));
	expect(onRecorded).toHaveBeenCalledOnce();
});
