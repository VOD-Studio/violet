import { afterEach, expect, it, vi } from "vitest";
import { estimateVoiceSeconds, loadVoice, peaksOf, resample, waveBarCount } from "../voice-wave";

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
	expect(estimateVoiceSeconds({ mime_type: "audio/mpeg", size: 80_000 }, "")).toBe(10);
	expect(estimateVoiceSeconds({ mime_type: "audio/ogg", size: 40_000 }, "")).toBe(10);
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
	expect(await loadVoice(remote)).toBeNull();
	expect((await loadVoice(remote))?.wave?.seconds).toBe(3);
	expect(fetcher).toHaveBeenCalledTimes(2);

	decodeAudioData.mockRejectedValue(new DOMException("", "EncodingError"));
	const unsupported = { url: "/federated-media/voice2", size: 9000 };
	expect((await loadVoice(unsupported))?.wave).toBeNull();
	expect((await loadVoice(unsupported))?.wave).toBeNull();
	expect(await loadVoice({ url: "/big.mp3", size: 20 * 1024 * 1024 })).toBeNull();
	expect(fetcher).toHaveBeenCalledTimes(3);
});

it("一条很慢的语音不挡住后面的，同时下载的条数有上限", async () => {
	const finish: (() => void)[] = [];
	const fetcher = vi.fn(
		() =>
			new Promise<Response>((resolve) => {
				finish.push(() => resolve(new Response(null, { status: 502 })));
			}),
	);
	vi.stubGlobal("fetch", fetcher);
	const all = [1, 2, 3, 4].map((i) => loadVoice({ url: `/slow/${i}`, size: 1 }));
	expect(fetcher).toHaveBeenCalledTimes(3);
	finish[1]();
	await all[1];
	await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(4));
	for (const done of finish) done();
	expect(await Promise.all(all)).toEqual([null, null, null, null]);
});
