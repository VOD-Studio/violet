---
status: accepted
---

# 简历 PDF 渲染采用独立容器的 Go + chromedp 二进制

简历导出需要与前台 `ResumePaper` 保持同一套 CSS 分页与字体排版，不能靠后端手绘 PDF。但无头 Chromium 单实例常驻内存 200–800 MB，且会执行页面脚本和子资源加载；把它放进主站 `blog-api` 容器会放大 OOM 与 SSRF 爆炸半径。因此渲染进程与主站容器解耦，部署为独立的 `resume-renderer` 容器，仅挂载 `internal: true` 的 `violet_resume_renderer` 网络，无外网出口。

渲染进程由 Go 编写，作为 `api/cmd/resume-renderer` 与 `api/Dockerfile.renderer` 放在既有 `api/` 模块内，不另立顶层 `services/` 目录，也不引入 Node 服务端或第三方容器服务（如 Gotenberg）：

- **单栈与工具链统一**：复用 `api/go.mod`、Go CI、`-race` 与 `go vet`，不引入第三套运行时或独立锁文件。渲染核心位于 `api/internal/infrastructure/resumerenderer`，主站 `cmd/server` 不导入 `chromedp`，不增加主站二进制体积。
- **精细 CDP 控制**：通过 `chromedp` 直接使用 CDP 能力——每个任务独占隐身 `BrowserContext`、导航前注入 `window.__VIOLET_RESUME_PRINT_PAYLOAD__`、启用 `Fetch.enable` 白名单拦截、自动关闭 JS 弹窗、监听目标崩溃、读取 `window.__VIOLET_RESUME_PRINT_READY__` 后再打印矢量且带书签大纲的 Tagged PDF。
- **可控生命周期**：按 `MAX_CONCURRENT` / `MAX_QUEUE` 限并发，超过 `MAX_JOBS_PER_BROWSER` 或 Chromium 整棵进程树 RSS 超过 `MAX_BROWSER_RSS_MB` 时等待在途任务排空再平滑滚动重启；浏览器意外断开时自动拉起新实例重试一次。

关键安全与运行不变量：

1. **网络与头像零外联**：`Fetch.requestPaused` 仅放行同源 `PRINT_BASE_URL`、`data:`、`blob:` 与 `about:blank`，其余 URL（含公网 CDN 与云元数据地址）以 `BlockedByClient` 立即阻断。主站 `api` 在发往渲染器前将合法本站头像内联为 base64 `data:` URI。
2. **内网静态资源直出**：生产 `web/server.mjs` 对 `/assets/*` 提供 `dist/client/assets` 只读回退，使 `resume-renderer` 直连 `http://web:3000/internal/resume-print` 时无需绕行公网 Nginx；公网请求仍由 Nginx 处理。
3. **离线字体对齐**：`api/Dockerfile.renderer` 内置 Alpine `chromium` 与 `Noto CJK / Inter / JetBrains Mono`，并通过 `api/build/resume-renderer-fonts.conf` 将 `Noto Sans SC`、`Noto Serif SC`、`Maple Mono` 映射到容器内置字体，构建期以 `fc-match` 校验。
4. **未配置可降级**：未设置 `RESUME_PDF_RENDERER_URL` 时后端明确返回 `PDF_RENDERER_UNAVAILABLE`，前端保留浏览器原生打印路径。
