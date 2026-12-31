import type { Mesh } from "./lake-mesh";

/** 编译并链接一对着色器，顶点数据固定在 0 号属性 `a`。编不过时返回空。 */
export function compileProgram(
	gl: WebGLRenderingContext,
	vertex: string,
	fragment: string,
): WebGLProgram | null {
	const program = gl.createProgram();
	if (!program) return null;
	for (const [type, source] of [
		[gl.VERTEX_SHADER, vertex],
		[gl.FRAGMENT_SHADER, fragment],
	] as const) {
		const shader = gl.createShader(type);
		if (!shader) return null;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		gl.attachShader(program, shader);
	}
	gl.bindAttribLocation(program, 0, "a");
	gl.linkProgram(program);
	return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

/** 显卡上的一份网格。 */
export interface MeshBuffers {
	vertices: WebGLBuffer | null;
	indices: WebGLBuffer | null;
	count: number;
}

export const createMeshBuffers = (gl: WebGLRenderingContext): MeshBuffers => ({
	vertices: gl.createBuffer(),
	indices: gl.createBuffer(),
	count: 0,
});

export function uploadMesh(gl: WebGLRenderingContext, buffers: MeshBuffers, mesh: Mesh) {
	gl.bindBuffer(gl.ARRAY_BUFFER, buffers.vertices);
	gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
	gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.indices);
	gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
	buffers.count = mesh.indices.length;
}

/** 接下来的 `drawElements` 用这个程序画这份网格。 */
export function selectProgram(
	gl: WebGLRenderingContext,
	program: WebGLProgram,
	buffers: MeshBuffers,
) {
	// biome-ignore lint/correctness/useHookAtTopLevel: 这是 WebGL 的方法，不是 React hook
	gl.useProgram(program);
	gl.bindBuffer(gl.ARRAY_BUFFER, buffers.vertices);
	gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.indices);
	gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
}

/**
 * 下载图片做成贴图，到了以后调用 `onLoad`。
 *
 * @remarks 图片要与页面同源或允许跨站读取，否则显卡读不到，贴图一直是空的。
 */
export function loadTexture(
	gl: WebGLRenderingContext,
	source: string,
	onLoad: () => void,
): { texture: WebGLTexture | null; aspect: number } {
	const loaded = { texture: null as WebGLTexture | null, aspect: 1 };
	const image = new Image();
	image.crossOrigin = "anonymous";
	image.onload = () => {
		if (gl.isContextLost()) return;
		const texture = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
		loaded.texture = texture;
		loaded.aspect = image.naturalWidth / image.naturalHeight;
		onLoad();
	};
	image.src = source;
	return loaded;
}

/** 画布用透明底、省电，颜色按已乘透明度混合。拿不到或已丢失时返回空。 */
export function openWaterContext(canvas: HTMLCanvasElement): WebGLRenderingContext | null {
	const gl = canvas.getContext("webgl", {
		alpha: true,
		antialias: false,
		depth: false,
		stencil: false,
		powerPreference: "low-power",
	});
	if (!gl || gl.isContextLost()) return null;
	gl.enable(gl.BLEND);
	gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
	gl.enableVertexAttribArray(0);
	return gl;
}

/** 有的安卓机上下文坏了却不报丢失，画出来一片白；正常的画面左下角不会是纯白。 */
export function isBlankContext(gl: WebGLRenderingContext): boolean {
	const pixel = new Uint8Array(4);
	gl.readPixels(gl.drawingBufferWidth >> 2, 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
	return gl.getError() !== 0 || pixel.every((value) => value > 252);
}
