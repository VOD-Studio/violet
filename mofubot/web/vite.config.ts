import { defineConfig } from "vite";

// 产物名称不带哈希：服务端每次都要求浏览器确认更新，网站嵌入的地址也不会变。
export default defineConfig(({ mode }) => ({
	esbuild: { jsx: "automatic", jsxImportSource: "preact" },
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
					rollupOptions: { output: { entryFileNames: "app.js", assetFileNames: "app[extname]" } },
				},
	root: mode === "admin" ? undefined : ".",
}));
