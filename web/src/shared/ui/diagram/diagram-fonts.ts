import figtreeUrl from "@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2?url";
import figtreeLicense from "@fontsource-variable/figtree/LICENSE?raw";

/** 与 styles/lake-palette.css 里的正文字体同一份；中文和其余字符用系统字体。 */
const FAMILY = "Figtree Variable";
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
let embedded: Promise<string> | undefined;

/** 排版前等正文字体就绪，否则量出来的字宽不对。字体取不到时照常用系统字体排版。 */
export async function loadDiagramFonts(): Promise<void> {
	// jsdom 没有字体引擎
	if (typeof document === "undefined" || !document.fonts?.load) return;
	await document.fonts.load(`600 16px "${FAMILY}"`).catch(() => undefined);
}

async function fetchFont(): Promise<string> {
	const response = await fetch(figtreeUrl);
	if (!response.ok) throw new Error(`图表字体加载失败：HTTP ${response.status}`);
	const bytes = new Uint8Array(await response.arrayBuffer());
	let binary = "";
	for (let offset = 0; offset < bytes.length; offset += 8192) {
		binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
	}
	return `data:font/woff2;base64,${btoa(binary)}`;
}

/** 让 SVG 离开站点也能独立打开：内嵌正文字体和它的许可，底色画成一块矩形。 */
export async function makeStandalone(svg: string): Promise<string> {
	embedded ??= fetchFont().catch((error: unknown) => {
		embedded = undefined;
		throw error;
	});
	const font = await embedded;
	const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
	const root = parsed.documentElement as unknown as SVGSVGElement;
	if (root.namespaceURI !== SVG_NAMESPACE || parsed.querySelector("parsererror")) {
		throw new Error("无法解析待导出的图表 SVG");
	}
	const style = parsed.createElementNS(SVG_NAMESPACE, "style");
	style.textContent = `@font-face{font-family:"${FAMILY}";src:url("${font}") format("woff2");font-weight:300 900;}`;
	const metadata = parsed.createElementNS(SVG_NAMESPACE, "metadata");
	metadata.textContent = `${FAMILY}\n${figtreeLicense}`;
	root.prepend(style, metadata);
	const panel = root.style.backgroundColor;
	const [x, y, width, height] = (root.getAttribute("viewBox") ?? "").split(/[\s,]+/);
	if (panel && height) {
		const backing = parsed.createElementNS(SVG_NAMESPACE, "rect");
		for (const [name, value] of Object.entries({ x, y, width, height })) {
			backing.setAttribute(name, value);
		}
		// Mermaid 的样式表按图的 id 给 rect 上色，行内样式才压得住
		backing.setAttribute("style", `fill:${panel};stroke:none`);
		metadata.after(backing);
	}
	return new XMLSerializer().serializeToString(root);
}
