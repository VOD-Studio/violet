import assert from "node:assert/strict";
import { test } from "node:test";
import { barCount, clock, loudness } from "../src/admin/waveform.ts";

test("最响处为 1，接近无声时不放大底噪", () => {
	const speech = Float32Array.from({ length: 400 }, (_, i) => (i < 200 ? 0.5 : 0.125));
	assert.deepEqual(loudness(speech, 4), [1, 1, 0.5, 0.5]);
	assert.ok(Math.max(...loudness(new Float32Array(400).fill(0.0002), 4)) < 0.2);
});

test("说得越久波形越长，一分钟封顶", () => {
	assert.ok(barCount(1) < barCount(10));
	assert.equal(barCount(60), barCount(600));
	assert.equal(clock(67.8), "1:07");
});
