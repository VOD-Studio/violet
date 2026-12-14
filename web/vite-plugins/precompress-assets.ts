import { readdir, readFile, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import type { Plugin } from "vite";

/** 需要生成 .gz 预压缩副本以命中 Nginx gzip_static 的静态资源扩展名。 */
const COMPRESSIBLE_EXTENSIONS = new Set([
	".js",
	".mjs",
	".css",
	".svg",
	".json",
	".wasm",
	".txt",
	".xml",
	".webmanifest",
	".html",
]);

/** 小于 1KB 的文件不生成预压缩副本，避免压缩开销与额外 inode。 */
const MIN_PRECOMPRESS_BYTES = 1024;

async function walkFiles(dir: string): Promise<string[]> {
	const entries = await readdir(dir, { withFileTypes: true });
	const files: string[] = [];
	for (const entry of entries) {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) {
			files.push(...(await walkFiles(full)));
		} else if (entry.isFile()) {
			files.push(full);
		}
	}
	return files;
}

/**
 * 构建期为客户端静态产物生成 level 9 的 `.gz` 旁路文件，供生产 Nginx `gzip_static on;` 零 CPU 直出。
 *
 * @param rootDir - web 包根目录（用于定位 `dist/client`）
 */
export function precompressAssetsPlugin(rootDir: string): Plugin {
	return {
		name: "violet-precompress-assets",
		apply: "build",
		async closeBundle() {
			if (this.environment && this.environment.name !== "client") {
				return;
			}
			const clientDir = resolve(rootDir, "dist/client");
			let files: string[];
			try {
				files = await walkFiles(clientDir);
			} catch {
				return;
			}
			await Promise.all(
				files.map(async (filePath) => {
					if (!COMPRESSIBLE_EXTENSIONS.has(extname(filePath).toLowerCase())) {
						return;
					}
					const raw = await readFile(filePath);
					if (raw.byteLength < MIN_PRECOMPRESS_BYTES) {
						return;
					}
					const compressed = gzipSync(raw, { level: 9 });
					if (compressed.byteLength < raw.byteLength) {
						await writeFile(`${filePath}.gz`, compressed);
					}
				}),
			);
		},
	};
}
