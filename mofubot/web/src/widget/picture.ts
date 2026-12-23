/** 发送前在浏览器里处理图片：缩小后再上传，同时去掉拍摄地点等附带信息。 */

const MAX_SIDE = 1600;
/** 与服务端的单张上限一致 */
const MAX_BYTES = 1 << 20;

/** 返回 JPEG 的 data URL，读不出图片时报错 */
export async function shrink(file: Blob): Promise<string> {
	const bitmap = await createImageBitmap(file).catch(() => {
		throw new Error("这个文件不是能读取的图片");
	});
	try {
		const canvas = document.createElement("canvas");
		const context = canvas.getContext("2d");
		if (!context) throw new Error("浏览器处理不了图片");
		for (let side = MAX_SIDE; ; side *= 0.7) {
			const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
			canvas.width = Math.max(1, Math.round(bitmap.width * scale));
			canvas.height = Math.max(1, Math.round(bitmap.height * scale));
			// JPEG 没有透明，不垫底色会变成黑的。
			context.fillStyle = "#fff";
			context.fillRect(0, 0, canvas.width, canvas.height);
			context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
			const url = canvas.toDataURL("image/jpeg", 0.85);
			if (((url.length - url.indexOf(",") - 1) * 3) / 4 <= MAX_BYTES) return url;
		}
	} finally {
		bitmap.close();
	}
}
