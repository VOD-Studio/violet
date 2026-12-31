import { compileProgram, createMeshBuffers, selectProgram, uploadMesh } from "./gl";
import { bandMesh, lineMesh } from "./lake-mesh";
import { LAKE_FRAGMENT, LAKE_VERTEX, LINE_FRAGMENT, LINE_VERTEX } from "./lake-shaders";
import { mixByDusk, type WaterPainter } from "./water-stage";

const TONES = {
	band: [
		[0.643, 0.816, 0.875, 1],
		[0.039, 0.165, 0.216, 1],
	],
	line: [
		[1, 1, 1, 0.82],
		[0.42, 0.74, 0.86, 0.32],
	],
} as const;

/** 湖面：三层水色和一行行粼光，与聊天里的湖面是同一片水。 */
export function createLakePainter(gl: WebGLRenderingContext): WaterPainter | null {
	const bands = compileProgram(gl, LAKE_VERTEX, LAKE_FRAGMENT);
	const lines = compileProgram(gl, LINE_VERTEX, LINE_FRAGMENT);
	if (!bands || !lines) return null;
	const layer = (program: WebGLProgram, tones: (typeof TONES)["band" | "line"]) => ({
		program,
		tones,
		buffers: createMeshBuffers(gl),
		at: {
			size: gl.getUniformLocation(program, "size"),
			ratio: gl.getUniformLocation(program, "ratio"),
			time: gl.getUniformLocation(program, "time"),
			ripples: gl.getUniformLocation(program, "ripples[0]"),
			color: gl.getUniformLocation(program, "color"),
			reveal: gl.getUniformLocation(program, "reveal"),
		},
	});
	const band = layer(bands, TONES.band);
	const line = layer(lines, TONES.line);
	return {
		resize(width, height) {
			uploadMesh(gl, band.buffers, bandMesh(width));
			uploadMesh(gl, line.buffers, lineMesh(width, height));
		},
		draw({ width, height, ratio, time, dusk, ripples }) {
			for (const { program, tones, buffers, at } of [band, line]) {
				selectProgram(gl, program, buffers);
				gl.uniform2f(at.size, width, height);
				gl.uniform1f(at.ratio, ratio);
				gl.uniform1f(at.time, time);
				gl.uniform4fv(at.ripples, ripples);
				gl.uniform4fv(at.color, mixByDusk(tones[0], tones[1], dusk));
				gl.uniform1f(at.reveal, 0);
				gl.drawElements(gl.TRIANGLES, buffers.count, gl.UNSIGNED_SHORT, 0);
			}
		},
	};
}
