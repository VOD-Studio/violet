import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";
import { translate } from "./messages.ts";

/** 字体包同时带有 woff2 和 woff，浏览器都支持前者，去掉后者可以让产物小一半 */
const woff2Only: Plugin = {
	name: "woff2-only",
	enforce: "pre",
	transform: (code, id) => (id.includes("@fontsource") ? code.replace(/, url\([^)]+\.woff\) format\('woff'\)/g, "") : undefined),
};

/** 把后台源码里的中文换成按语言查表，服务端给的译文也在同一张表里 */
const localized: Plugin = {
	name: "localized",
	enforce: "pre",
	transform(code, id) {
		if (!/\/src\/(admin|shared)\/.*\.tsx?$/.test(id) || id.endsWith("/i18n.ts")) return;
		const out = translate(code, id);
		if (out.messages.length === 0) return;
		const runtime = new URL("./src/admin/i18n.ts", import.meta.url).pathname;
		return { code: `${out.code}\nimport { rich as __rich, t as __t } from ${JSON.stringify(runtime)};`, map: null };
	},
};

// 脚本和样式的名称不带哈希：服务端每次都要求浏览器确认更新，网站嵌入的地址也不会变。
// 字体和图片带哈希，可以一直缓存。
export default defineConfig(({ mode }) => ({
	// 聊天窗口要嵌进别人的网页，用体积小的 Preact；后台用 React 和 shadcn/ui。
	esbuild: { jsx: "automatic", jsxImportSource: mode === "widget" ? "preact" : "react" },
	plugins: mode === "widget" ? [] : [localized, woff2Only, tailwindcss()],
	base: "./",
	publicDir: mode === "widget" ? false : "public",
	build:
		mode === "widget"
			? {
					outDir: "dist",
					emptyOutDir: false,
					target: "es2022",
					lib: { entry: "src/widget/main.tsx", formats: ["iife"], name: "__mofubotWidget", fileName: () => "widget.js" },
				}
			: {
					outDir: "dist/admin",
					emptyOutDir: true,
					target: "es2022",
					chunkSizeWarningLimit: 750,
					// 页面的安全策略不允许 data: 字体。
					assetsInlineLimit: 0,
					rollupOptions: {
						// 组件库里的 "use client" 标记对打包没有影响。
						onwarn: (warning, warn) => warning.code !== "MODULE_LEVEL_DIRECTIVE" && warn(warning),
						output: {
							entryFileNames: "app.js",
							chunkFileNames: "files/[name]-[hash].js",
							assetFileNames: ({ names }) => (names[0]?.endsWith(".css") ? "app.css" : "files/[name]-[hash][extname]"),
						},
					},
				},
	root: mode === "admin" ? undefined : ".",
}));
