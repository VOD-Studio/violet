import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { shrinkImage } from "../shrink-image";

const photo = (type = "image/jpeg", size = 300 * 1024, name = "海边.照片.jpg") =>
	new File([new Uint8Array(size)], name, { type });

let drawn: number[] = [];
let encode: (type: string) => Blob;

beforeEach(() => {
	drawn = [];
	encode = (type) => new Blob([new Uint8Array(1000)], { type });
	vi.stubGlobal(
		"createImageBitmap",
		vi.fn(async () => ({ width: 4000, height: 3000, close: () => {} })),
	);
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
		drawImage: (_: unknown, ...rest: number[]) => {
			drawn = rest;
		},
	} as unknown as RenderingContext);
	vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done, type) =>
		done(encode(type ?? "")),
	);
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

it("大图缩到长边 2560 并编码成 WebP", async () => {
	const file = await shrinkImage(photo());
	expect(file).toMatchObject({ name: "海边.照片.webp", type: "image/webp", size: 1000 });
	expect(drawn).toEqual([0, 0, 2560, 1920]);
});

it("小图、动图和其他格式不处理", async () => {
	for (const file of [photo("image/jpeg", 1000), photo("image/gif"), photo("image/webp")])
		expect(await shrinkImage(file)).toBe(file);
	expect(createImageBitmap).not.toHaveBeenCalled();
});

it("浏览器不会编码 WebP 时照片改用 JPEG，PNG 保持原样", async () => {
	encode = (type) =>
		new Blob([new Uint8Array(1000)], { type: type === "image/webp" ? "image/png" : type });
	expect(await shrinkImage(photo())).toMatchObject({ name: "海边.照片.jpg", type: "image/jpeg" });
	const png = photo("image/png");
	expect(await shrinkImage(png)).toBe(png);
});

it("没有变小或读不了时用原文件", async () => {
	const file = photo();
	encode = (type) => new Blob([new Uint8Array(400 * 1024)], { type });
	expect(await shrinkImage(file)).toBe(file);
	vi.mocked(createImageBitmap).mockRejectedValue(new Error("损坏"));
	expect(await shrinkImage(file)).toBe(file);
});
