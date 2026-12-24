/** 长边上限，像素。 */
const MAX_EDGE = 2560;
const QUALITY = 0.85;
/** 比这还小的图片不值得重新编码。 */
const MIN_BYTES = 200 * 1024;

/**
 * 把 JPEG 和 PNG 照片、截图缩到长边 2560 像素并编码成 WebP，上传更快，服务器也不用再转码。
 *
 * @remarks 动图和其他格式原样返回；浏览器不能编码 WebP、处理失败或没有变小时也返回原文件。
 * 需要原图时应以文件发送。
 */
export async function shrinkImage(file: File): Promise<File> {
	if (!/^image\/(jpeg|png)$/.test(file.type) || file.size < MIN_BYTES) return file;
	let bitmap: ImageBitmap | undefined;
	try {
		bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
		const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
		const canvas = document.createElement("canvas");
		canvas.width = Math.max(1, Math.round(bitmap.width * scale));
		canvas.height = Math.max(1, Math.round(bitmap.height * scale));
		const context = canvas.getContext("2d");
		if (!context) return file;
		context.imageSmoothingQuality = "high";
		context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
		const encode = (type: string) =>
			new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, QUALITY));
		let blob = await encode("image/webp");
		// 不会编码 WebP 的浏览器给出 PNG；照片改用 JPEG，PNG 可能带透明，保持原样
		if (blob?.type !== "image/webp" && file.type === "image/jpeg")
			blob = await encode("image/jpeg");
		if (!blob || blob.type === "image/png" || blob.size >= file.size) return file;
		const name = `${file.name.replace(/\.[^.]*$/, "")}.${blob.type === "image/webp" ? "webp" : "jpg"}`;
		return new File([blob], name, { type: blob.type, lastModified: file.lastModified });
	} catch {
		return file;
	} finally {
		bitmap?.close();
	}
}
