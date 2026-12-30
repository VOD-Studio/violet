import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { recordingToWav } from "../../lib/voice-wav";
import { ChatDraftProvider, useChatDraftSummary } from "../use-chat-draft";
import { MAX_VOICE_SECONDS, MIN_VOICE_MS, useVoiceRecorder } from "../use-voice-recorder";

const wav = new File(["wav"], "voice.wav", { type: "audio/wav" });
vi.mock("../../lib/voice-wav", () => ({ recordingToWav: vi.fn(async () => wav) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));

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

let now = 0;
const speak = (ms: number) => {
	now += ms;
};

beforeEach(() => {
	now = 1_000_000;
	vi.spyOn(Date, "now").mockImplementation(() => now);
	vi.mocked(recordingToWav).mockClear();
	vi.stubGlobal("URL", { createObjectURL: () => "blob:take", revokeObjectURL: vi.fn() });
	stopTrack.mockReset();
	getUserMedia
		.mockReset()
		.mockResolvedValue({ getTracks: () => [{ stop: stopTrack, enabled: true }] });
	vi.stubGlobal("MediaRecorder", FakeRecorder);
	vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function setup() {
	const onRecorded = vi.fn();
	const hook = renderHook(
		({ room }) => ({
			...useVoiceRecorder(room, onRecorded),
			draft: useChatDraftSummary("a"),
		}),
		{ initialProps: { room: "a" }, wrapper: ChatDraftProvider },
	);
	return { ...hook, onRecorded };
}

it("录完交出文件并关闭麦克风", async () => {
	const { result, onRecorded } = setup();
	await act(async () => result.current.start());
	expect(result.current.status).toBe("recording");
	speak(MIN_VOICE_MS);
	await act(async () => result.current.finish());
	await waitFor(() => expect(result.current.status).toBe("idle"));
	expect(onRecorded).toHaveBeenCalledExactlyOnceWith(wav);
	expect(stopTrack).toHaveBeenCalledOnce();
});

it("太短的录音丢弃，不发送空语音", async () => {
	const { result, onRecorded } = setup();
	await act(async () => result.current.start());
	speak(MIN_VOICE_MS - 1);
	await act(async () => result.current.finish());
	expect(result.current.status).toBe("idle");
	expect(stopTrack).toHaveBeenCalledOnce();
	expect(onRecorded).not.toHaveBeenCalled();
});

it("暂停后可以试听，接着录会作废试听并把各段一起交出", async () => {
	const { result, onRecorded } = setup();
	await act(async () => result.current.start());
	speak(500);
	await act(async () => result.current.pause());
	expect(result.current.status).toBe("paused");
	expect(result.current.previewURL).toBe("blob:take");
	expect(stopTrack).not.toHaveBeenCalled();
	// 暂停的时间不算进录音
	speak(60_000);
	await act(async () => result.current.resume());
	expect(result.current.status).toBe("recording");
	expect(result.current.previewURL).toBeNull();
	speak(500);
	await act(async () => result.current.finish());
	expect(vi.mocked(recordingToWav).mock.lastCall?.[0]).toHaveLength(2);
	expect(onRecorded).toHaveBeenCalledExactlyOnceWith(wav);
});

it("上一段还没转好时连点两次继续，只接着录一份", async () => {
	const { result } = setup();
	await act(async () => result.current.start());
	speak(500);
	const start = vi.spyOn(FakeRecorder.prototype, "start");
	await act(async () => {
		void result.current.pause();
		void result.current.resume();
		void result.current.resume();
	});
	expect(result.current.status).toBe("recording");
	expect(start).toHaveBeenCalledOnce();
});

it("暂停时直接发送，沿用已经转好的文件", async () => {
	const { result, onRecorded } = setup();
	await act(async () => result.current.start());
	speak(2000);
	await act(async () => result.current.pause());
	await act(async () => result.current.finish());
	expect(recordingToWav).toHaveBeenCalledOnce();
	expect(onRecorded).toHaveBeenCalledExactlyOnceWith(wav);
	expect(result.current.status).toBe("idle");
});

it("取消时丢弃录音并关闭麦克风", async () => {
	const { result, onRecorded } = setup();
	await act(async () => result.current.start());
	speak(2000);
	await act(async () => result.current.cancel());
	expect(result.current.status).toBe("idle");
	expect(stopTrack).toHaveBeenCalledOnce();
	expect(onRecorded).not.toHaveBeenCalled();
});

it("切换会话时停下并留在原会话，回来能接着录再一起发出", async () => {
	const { result, rerender, onRecorded } = setup();
	await act(async () => result.current.start());
	speak(2000);
	await act(async () => rerender({ room: "b" }));
	expect(result.current.status).toBe("idle");
	expect(stopTrack, "离开后不再占用麦克风").toHaveBeenCalledOnce();
	expect(result.current.draft).toBe("语音 0:02");

	await act(async () => rerender({ room: "a" }));
	expect(result.current.status).toBe("paused");
	expect(result.current.seconds).toBe(2);
	expect(result.current.previewURL).toBe("blob:take");
	expect(result.current.draft).toBe("");

	await act(async () => result.current.resume());
	expect(getUserMedia).toHaveBeenCalledTimes(2);
	expect(result.current.status).toBe("recording");
	speak(1000);
	await act(async () => result.current.finish());
	expect(vi.mocked(recordingToWav).mock.lastCall?.[0]).toHaveLength(2);
	expect(onRecorded).toHaveBeenCalledExactlyOnceWith(wav);
});

it("回来继续录时打不开麦克风，已录的内容还在", async () => {
	const { result, rerender } = setup();
	await act(async () => result.current.start());
	speak(2000);
	await act(async () => rerender({ room: "b" }));
	await act(async () => rerender({ room: "a" }));
	getUserMedia.mockRejectedValue(new DOMException("", "NotAllowedError"));
	await act(async () => result.current.resume());
	expect(result.current.status).toBe("paused");
	expect(result.current.previewURL).toBe("blob:take");
});

it("误触的录音切走就丢弃", async () => {
	const { result, rerender } = setup();
	await act(async () => result.current.start());
	speak(MIN_VOICE_MS - 1);
	await act(async () => rerender({ room: "b" }));
	expect(result.current.draft).toBe("");
});

it("点了发送再切走，仍发到原来的会话；取消才作废", async () => {
	for (const leave of [true, false]) {
		let finishEncoding: (file: File) => void = () => {};
		vi.mocked(recordingToWav).mockReturnValueOnce(
			new Promise((resolve) => (finishEncoding = resolve)),
		);
		const { result, rerender, onRecorded } = setup();
		await act(async () => result.current.start());
		speak(2000);
		await act(async () => void result.current.finish());
		if (leave) await act(async () => rerender({ room: "b" }));
		else await act(async () => result.current.cancel());
		await act(async () => finishEncoding(wav));
		expect(onRecorded).toHaveBeenCalledTimes(leave ? 1 : 0);
	}
});

it("授权期间取消不会留下打开的麦克风", async () => {
	let allow: (stream: unknown) => void = () => {};
	getUserMedia.mockReturnValue(new Promise((resolve) => (allow = resolve)));
	const { result } = setup();
	act(() => void result.current.start());
	act(() => result.current.cancel());
	await act(async () => allow({ getTracks: () => [{ stop: stopTrack, enabled: true }] }));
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
