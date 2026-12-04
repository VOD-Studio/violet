/**
 * 生产 SSR 启动器（srvx/node）
 *
 * TanStack Start 的 vite build 产出 dist/server/server.js，
 * 导出一个 { fetch(Request): Response } handler，但不自带 HTTP 监听。
 * 用 srvx（@tanstack/start-plugin-core 的传递依赖，这里提升为直接依赖）
 * 做 node:http 桥接：内置 backpressure、body 大小限制、优雅退出、PORT=0 随机端口。
 *
 * 公网静态资源（dist/client/、/uploads）仍由前置 Nginx 直出；
 * 仅对 `/assets/` 提供本地只读回退，供内网直连容器的 `resume-renderer` 渲染 `/internal/resume-print` 时加载 JS/CSS。
 *
 * 运行：node server.mjs（由 Dockerfile CMD 调用）
 * 监听端口由 PORT 环境变量控制（默认 3000），HOST 默认 0.0.0.0。
 */
import { readFile } from "node:fs/promises";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "srvx/node";

const __dirname = dirname(fileURLToPath(import.meta.url));
const clientAssetsRoot = resolve(__dirname, "dist/client/assets");

const ASSET_MIME_TYPES = {
	".css": "text/css; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".woff": "font/woff",
	".woff2": "font/woff2",
	".ttf": "font/ttf",
	".wasm": "application/wasm",
};

/**
 * 为内网直连 `web:3000` 的容器提供 `/assets/*` 静态产物只读服务。
 * 严格限定路径位于 `dist/client/assets` 内，防止路径穿越。
 */
async function tryServeClientAsset(request) {
	if (request.method !== "GET" && request.method !== "HEAD") {
		return null;
	}
	const pathname = new URL(request.url).pathname;
	if (!pathname.startsWith("/assets/")) {
		return null;
	}

	let relPath;
	try {
		relPath = decodeURIComponent(pathname.slice("/assets/".length));
	} catch {
		return new Response("Bad Request", { status: 400 });
	}
	if (!relPath || relPath.includes("\0")) {
		return new Response("Bad Request", { status: 400 });
	}

	const filePath = resolve(clientAssetsRoot, relPath);
	if (filePath !== clientAssetsRoot && !filePath.startsWith(clientAssetsRoot + sep)) {
		return new Response("Forbidden", { status: 403 });
	}

	try {
		const data = await readFile(filePath);
		const contentType = ASSET_MIME_TYPES[extname(filePath).toLowerCase()] || "application/octet-stream";
		return new Response(request.method === "HEAD" ? null : data, {
			status: 200,
			headers: {
				"Content-Type": contentType,
				"Content-Length": String(data.byteLength),
				"Cache-Control": "public, max-age=31536000, immutable",
			},
		});
	} catch (err) {
		if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") {
			return null;
		}
		throw err;
	}
}

const serverEntry = await import(join(__dirname, "dist/server/server.js"));
const handler = serverEntry.default;

if (!handler || typeof handler.fetch !== "function") {
	console.error("[server.mjs] dist/server/server.js 未导出 { fetch }，build 可能不完整");
	process.exit(1);
}

serve({
	fetch: async (request) => {
		const assetResponse = await tryServeClientAsset(request);
		if (assetResponse) {
			return assetResponse;
		}
		return handler.fetch(request);
	},
	// port/hostname 不显式传：srvx 自动读 PORT/HOST 环境变量（默认 3000 / 0.0.0.0）
	// gracefulShutdown 默认开启（SIGINT/SIGTERM）
});
