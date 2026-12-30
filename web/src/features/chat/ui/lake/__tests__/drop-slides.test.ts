import { expect, it } from "vitest";
import { createDropSlides } from "../drop-slides";

const size = { width: 1440, height: 900 };

it("水珠出现后只往下滑，最多三颗，滑出画面后不再算作在动", () => {
	const slides = createDropSlides(() => 0.5);
	expect(slides.sliding(size.height)).toBe(false);
	let previous = 0;
	for (let step = 0; step < 60; step++) {
		slides.advance(0.05, size);
		const y = slides.uniforms().beads[1];
		expect(y).toBeGreaterThanOrEqual(previous);
		previous = y;
	}
	expect(slides.sliding(size.height)).toBe(true);
	for (let step = 0; step < 2000; step++) {
		slides.advance(0.05, size);
		const { beads, trails } = slides.uniforms();
		expect(beads).toHaveLength(12);
		expect([...beads, ...trails].every(Number.isFinite)).toBe(true);
	}
});

it("水珠长大时半径从 0 开始，水痕从出发的高度算起", () => {
	const slides = createDropSlides(() => 0.5);
	for (let step = 0; step < 29; step++) slides.advance(0.05, size);
	const early = slides.uniforms().beads;
	for (let step = 0; step < 40; step++) slides.advance(0.05, size);
	const later = slides.uniforms().beads;
	expect(early[2]).toBeLessThan(later[2]);
	expect(later[3]).toBeCloseTo(900 * 0.24);
});
