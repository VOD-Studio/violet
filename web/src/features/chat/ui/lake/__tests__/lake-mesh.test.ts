import { expect, it } from "vitest";
import { bandMesh, lineMesh } from "../lake-mesh";

it.each([
	[320, 480],
	[1440, 900],
	[7680, 4320],
])("%i×%i 的湖面铺满宽度，索引都指向存在的顶点", (width, height) => {
	for (const mesh of [bandMesh(width), lineMesh(width, height)]) {
		const count = mesh.vertices.length / 4;
		expect(count).toBeLessThanOrEqual(65_536);
		expect(mesh.indices.every((index) => index < count)).toBe(true);
		const xs = mesh.vertices.filter((_, index) => index % 4 === 0);
		expect(xs.reduce((a, b) => Math.max(a, b))).toBeGreaterThanOrEqual(width);
	}
	const ys = lineMesh(width, height).vertices.filter((_, index) => index % 4 === 1);
	expect(ys.reduce((a, b) => Math.max(a, b))).toBeGreaterThan(height - 21);
});
