import { expect, it } from "vitest";
import { encodeWav } from "../voice-wav";

it("编码为 16 位单声道 WAV，超出范围的样本截断", () => {
	const view = new DataView(encodeWav(new Float32Array([0, 1, -2]), 16000));
	const text = (offset: number) =>
		String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(offset + i)));
	expect([text(0), text(8), text(36)]).toEqual(["RIFF", "WAVE", "data"]);
	expect(view.byteLength).toBe(50);
	expect(view.getUint32(4, true)).toBe(42);
	expect(view.getUint32(24, true)).toBe(16000);
	expect([44, 46, 48].map((offset) => view.getInt16(offset, true))).toEqual([0, 32767, -32767]);
});
