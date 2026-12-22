# MCP 收口为统一 PAT 主入口与独立匿名通道
Status: accepted（2026-12-22，取代 ADR-0007 的多 PAT 端点拆分；保留 ADR-0008）

## 背景

ADR-0007 将文章与抓取拆为两个 PAT 端点，ADR-0008 新增匿名只读通道 `/api/v1/mcp/reader`。随后评论、笔记、路线图、简历各自新增独立端点，系统膨胀到 7 个 MCP URL、50 个工具。

接入摩擦随模块数量线性上升：在 Claude Code、Codex、VS Code、Gemini CLI 中要连续执行 7 条添加命令，Cursor 要点 7 次 deeplink。主力客户端通常全部接入，拆分并未降低上下文工具数，反而多出 7 段 `instructions` 与 7 条会话连接。

## 决策

收口为**两入口格局**，同时保留原有 5 个按域子路径作兼容路由：

```text
/api/v1/mcp          → violet（统一 PAT 入口，含全部 6 个鉴权业务域 + 公开阅读资源）
                       PAT 鉴权；按令牌 scopes 与可选 ?domains= 动态裁剪 tools/list、prompts/list 与 initialize 指令
                       路由限流 mcp（60/min），抓取/订阅类 tools/call 额外叠加 mcp-scraper（30/min）

/api/v1/mcp/reader   → violet-reader（匿名公开只读通道，ADR-0008 不变）
                       无鉴权；仅已发布文章/系列书 Resources 与 writing_style Prompt
                       独立限流 mcp-reader（120/min）
```

## 理由

1. **客户端配置降为一条**：持 PAT 的客户端只需配置 `https://xunrua.top/api/v1/mcp`。统一入口顺带提供公开 Resources 与 `writing_style`，无需再额外配置 `violet-reader`。
2. **权限即工具集**：`NewUnifiedServer` 通过 `AddReceivingMiddleware` 实时按当前请求 PAT 的 `Scopes` 过滤 `tools/list`、`prompts/list` 与 `initialize.Instructions`。最小权限令牌（例如仅含 `resumes:*`）只看到对应的 5 个工具，既避免 50 工具退化，又让后台在线编辑 PAT 权限后客户端免改配置即时生效。
3. **可选 `?domains=` 满足宽令牌瘦身**：持有全量 PAT 但在不支持工具懒加载的客户端接入时，可在 URL 附加 `?domains=posts,notes` 进一步收窄模块，无需服务端继续按域膨胀新端点。
4. **安全与限流边界不降级**：匿名与 PAT 仍由 `/api/v1/mcp/reader` 与 `/api/v1/mcp` 物理隔离；抓取域的 SSRF 限流在路由层通过检查 JSON-RPC `tools/call` 工具名复用现有 `mcp-scraper` 运行策略（30/min），`posts:scrape` / `subscriptions:*` 独立 scope 回收机制保持不变。

## 代价与兼容

- **工具命名空间合一**：全部 50 个工具当前零重名；后续新增跨模块工具须避免泛化命名（如 `create_item`），并在 `unifiedToolPolicies` 登记域与所需 scope（单测强制覆盖校验，防漏配）。
- **旧子路径保留**：`/api/v1/mcp/{scraper,comments,notes,roadmap,resumes}` 继续挂载，既有客户端配置不中断；后台 `/admin/mcp` 接入页收敛为展示统一入口 `violet` 与按需开启的匿名 `violet-reader`。
