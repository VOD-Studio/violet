import { afterEach, expect, it, vi } from "vitest";
import {
	estimateVoiceSeconds,
	loadVoiceWave,
	peaksOf,
	resample,
	waveBarCount,
} from "../voice-wave";

afterEach(() => vi.unstubAllGlobals());

it("峰值以最响处为准，接近无声时不放大底噪", () => {
	const speech = Float32Array.from({ length: 400 }, (_, i) => (i < 200 ? 0.5 : 0.125));
	const peaks = peaksOf(speech, 4);
	expect(peaks[0]).toBe(1);
	expect(peaks[3]).toBeCloseTo(0.5);
	expect(Math.max(...peaksOf(new Float32Array(400).fill(0.0002), 4))).toBeLessThan(0.2);
});

it("合并时保留最响的一格，数量不足时重复", () => {
	expect(resample([0.1, 0.9, 0.2, 0.3], 2)).toEqual([0.9, 0.3]);
	expect(resample([0.5], 3)).toEqual([0.5, 0.5, 0.5]);
	expect(resample([], 2)).toEqual([0, 0]);
});

it("本站录音由大小得出时长，其他格式按文字估计", () => {
	expect(estimateVoiceSeconds({ mime_type: "audio/wav", size: 44 + 32000 * 3 }, "")).toBe(3);
	expect(
		estimateVoiceSeconds({ mime_type: "audio/mpeg", size: 9000 }, "九个字的语音文字啊"),
	).toBe(2);
	expect(waveBarCount(1)).toBeLessThan(waveBarCount(10));
	expect(waveBarCount(60)).toBe(waveBarCount(600));
});

it("一时取不到的下次再试，解不开和太大的不再下载", async () => {
	const audio = { getChannelData: () => new Float32Array(400).fill(0.5), duration: 3 };
	const decodeAudioData = vi.fn().mockResolvedValue(audio);
	vi.stubGlobal(
		"OfflineAudioContext",
		class {
			decodeAudioData = decodeAudioData;
		},
	);
	const fetcher = vi
		.fn()
		.mockResolvedValueOnce(new Response(null, { status: 502 }))
		.mockImplementation(async () => new Response(new ArrayBuffer(8)));
	vi.stubGlobal("fetch", fetcher);
	const remote = { url: "/federated-media/voice1", size: 0 };
	expect(await loadVoiceWave(remote)).toBeNull();
	expect((await loadVoiceWave(remote))?.seconds).toBe(3);
	expect(fetcher).toHaveBeenCalledTimes(2);

	decodeAudioData.mockRejectedValue(new DOMException("", "EncodingError"));
	const unsupported = { url: "/federated-media/voice2", size: 9000 };
	expect(await loadVoiceWave(unsupported)).toBeNull();
	expect(await loadVoiceWave(unsupported)).toBeNull();
	expect(await loadVoiceWave({ url: "/big.mp3", size: 20 * 1024 * 1024 })).toBeNull();
	expect(fetcher).toHaveBeenCalledTimes(3);
});
