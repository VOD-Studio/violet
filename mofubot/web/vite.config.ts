import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// 产物名称不带哈希：服务端每次都要求浏览器确认更新，网站嵌入的地址也不会变。
export default defineConfig(({ mode }) => ({
	// 聊天窗口要嵌进别人的网页，用体积小的 Preact；后台用 React 和 shadcn/ui。
	esbuild: { jsx: "automatic", jsxImportSource: mode === "widget" ? "preact" : "react" },
	plugins: mode === "widget" ? [] : [tailwindcss()],
	base: "./",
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
					chunkSizeWarningLimit: 700,
					rollupOptions: {
						// 组件库里的 "use client" 标记对打包没有影响。
						onwarn: (warning, warn) => warning.code !== "MODULE_LEVEL_DIRECTIVE" && warn(warning),
						output: { entryFileNames: "app.js", assetFileNames: "app[extname]" },
					},
				},
	root: mode === "admin" ? undefined : ".",
}));
