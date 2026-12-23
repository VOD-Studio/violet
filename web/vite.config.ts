import { homedir } from "node:os";

import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";

import { tanstackStart } from "@tanstack/react-start/plugin/vite";

import viteReact from "@vitejs/plugin-react";
import { visualizer } from "rollup-plugin-visualizer";
import { defineConfig, loadEnv } from "vite";
import { agentStatusDevPlugin } from "./vite-plugins/agent-status-dev";
import { precompressAssetsPlugin } from "./vite-plugins/precompress-assets";

// 读取 .env / .env.local，使 dev 反向代理目标可配置，不污染已提交文件
const env = loadEnv("development", process.cwd(), "");
const apiProxyTarget = env.VITE_API_PROXY_TARGET || "http://localhost:9090";
// ANALYZE=true 时生成 chunk 体积可视化报告（.reports/stats.html），便于排查体积回退。
// 不随常规 build 触发，避免拖慢 CI。
const enableAnalyze = process.env.ANALYZE === "true";

const config = defineConfig({
	resolve: {
		tsconfigPaths: true,
		// 看板包根入口会附带导入默认样式；站点已在 styles.css 里引入一次并由 kanban.css 覆写 token，
		// 再从 JS 注入一份会排在覆写之后。站点只用无样式入口，/kanban 演示原样复用的包内示例也一样。
		alias: [{ find: /^@violetjs\/kanban$/, replacement: "@violetjs/kanban/unstyled" }],
	},
	plugins: [
		devtools(),
		tailwindcss(),
		tanstackStart(),
		viteReact(),
		agentStatusDevPlugin(import.meta.dirname),
		precompressAssetsPlugin(import.meta.dirname),
		// 体积分析报告（仅 ANALYZE=true 时启用）
		enableAnalyze &&
			visualizer({
				filename: ".reports/stats.html",
				template: "treemap",
				gzipSize: true,
				brotliSize: true,
			}),
	].filter(Boolean),
	// 生产分包：只拆全站静态必需、且不会与懒加载库冲突的稳定 vendor。
	// 不设 node_modules 兜底组——兜底组的 test 会把 wasm/editor/shiki 等动态
	// import 的库强制并入静态 chunk，摧毁项目的懒加载体系。
	build: {
		rolldownOptions: {
			output: {
				codeSplitting: {
					groups: [
						// React 运行时：全站必需，单独缓存
						{
							name: "react-vendor",
							test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
							priority: 30,
						},
						// TanStack 全家桶：路由 + query，全站必需
						{
							name: "tanstack-vendor",
							test: /node_modules[\\/]@tanstack[\\/]/,
							priority: 25,
						},
					],
				},
			},
		},
	},
	worker: { format: "es" },
	// dev 反向代理：浏览器同源请求 /api/* 和 /uploads/* 由 Vite 转发到 Go 后端，
	// 目标地址可通过 VITE_API_PROXY_TARGET 配置，默认 localhost:9090。
	// 与生产 nginx 反代行为一致（避免 dev 时跨域 Cookie/CSRF 边界问题）。
	// SSR 路径不走这里——服务端用 VITE_SSR_API_BASE_URL 直连后端。
	server: {
		proxy: {
			"/api": {
				target: apiProxyTarget,
				changeOrigin: true,
			},
			"/uploads": {
				target: apiProxyTarget,
				changeOrigin: true,
			},
			// 不改写 Host，MofuBot 据此判断请求来自已登记的站点。
			"/mofubot": {
				target: env.VITE_MOFUBOT_PROXY_TARGET || "http://localhost:8787",
				rewrite: (path) => path.replace(/^\/mofubot/, ""),
			},
		},
		// SSR 模块图经 pnpm 符号链接解析到 ~/Library/pnpm/store 真实路径后，
		// watcher 会对 store 里每个包目录建立 kqueue 监听（macOS 无 FSEvents 兜底），
		// 单实例即持有数万 FD，多开或叠加 air 等进程会触顶系统级文件表（随机 EMFILE）。
		// 依赖更新走 reinstall（动 node_modules 本身），无需监听 store 内容。
		watch: {
			ignored: ["**/node_modules/**", "**/.git/**", `${homedir()}/Library/pnpm/store/**`],
		},
	},
	// TanStack Start 的 #tanstack-{router,start}-entry 是插件运行时注册的虚拟模块，
	// 不能进入 rolldown 依赖优化（rolldown 把它当真实包解析失败）。
	// 排除所有 TanStack 内部包，让 plugin 自己处理这些模块。
	optimizeDeps: {
		// start-client-core 以裸子路径引用这两个依赖，首轮依赖预扫描发现不了，
		// 会话中途才「发现新增依赖 → 重新优化 → 整页 reload」；reload 后新旧模块图混用，
		// router 内部状态错位（如 match._nonReactive 为 undefined）。显式预打包消除抖动。
		include: ["@tanstack/router-core/ssr/client", "seroval"],
		exclude: [
			"@tanstack/createServerFn",
			"@tanstack/start-server-core",
			"@tanstack/start-plugin-core",
			"@tanstack/react-start",
			"@tanstack/react-start-server",
			"@tanstack/react-start-client",
			"@tanstack/server-functions-plugin",
		],
	},
});

export default config;
