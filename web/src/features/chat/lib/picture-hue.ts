/** 头像里最显眼的颜色的色相；没有图、图在别的站点、颜色偏灰时为 null。 */
export function pictureHue(image: Element | null): number | null {
	if (!(image instanceof HTMLImageElement) || !image.complete || !image.naturalWidth) return null;
	try {
		const canvas = document.createElement("canvas");
		canvas.width = 12;
		canvas.height = 12;
		const context = canvas.getContext("2d");
		if (!context) return null;
		context.drawImage(image, 0, 0, 12, 12);
		const { data } = context.getImageData(0, 0, 12, 12);
		let [red, green, blue, total] = [0, 0, 0, 0];
		for (let i = 0; i < data.length; i += 4) {
			const high = Math.max(data[i], data[i + 1], data[i + 2]);
			const low = Math.min(data[i], data[i + 1], data[i + 2]);
			const weight = ((high - low) * data[i + 3]) / 255;
			red += data[i] * weight;
			green += data[i + 1] * weight;
			blue += data[i + 2] * weight;
			total += weight;
		}
		if (total < 144 * 20) return null;
		const high = Math.max(red, green, blue);
		const range = high - Math.min(red, green, blue);
		if (range / total < 12) return null;
		const sector =
			high === red
				? (green - blue) / range
				: high === green
					? 2 + (blue - red) / range
					: 4 + (red - green) / range;
		return Math.round((sector * 60 + 360) % 360);
	} catch {
		// 图在别的站点上，读不到颜色
		return null;
	}
}
