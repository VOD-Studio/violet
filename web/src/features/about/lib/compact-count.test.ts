import { expect, it } from "vitest";
import { compactCount } from "./compact-count";

it.each([
	[0, "0"],
	[9999, "9,999"],
	[10_000, "1 万"],
	[186_420, "18.6 万"],
	[12_345_678, "1,234.6 万"],
])("%i 写成 %s", (value, text) => {
	expect(compactCount(value)).toBe(text);
});
