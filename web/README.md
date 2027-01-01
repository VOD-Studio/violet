# Violet Web

Violet 的 React 前端，使用 TanStack Start 提供 SSR 与文件路由。站点代码位于 `src/`，可复用组件包位于 `packages/`；两者在同一 pnpm workspace 中开发。

[快速开始](#快速开始) · [环境变量](#环境变量) · [路由](#路由) · [数据与认证](#数据与认证) · [样式与组件](#样式与组件) · [项目结构](#项目结构)

## 快速开始

本机开发需要 Node.js 22.12+ 和 pnpm 11。前端依赖 Go API；后端尚未启动时，先按[后端 README](../api/README.md#快速开始)准备。

使用整套容器环境时，在仓库根先运行 `make env` 并配置根 `.env`，再运行 `make docker-dev`；这条路径不要求本机安装 Go 或 Node.js。

只在本机运行前端时，从仓库根进入 `web/`：

```bash
cd web
pnpm install
```

首次配置将 [`.env.example`](.env.example) 复制为 `web/.env`；已有 `.env` 或 `.env.local` 时直接核对现有配置，不要覆盖。后端在本机 `:9090` 时可使用模板默认地址。

```bash
pnpm dev
```

访问 <http://localhost:5173>。**本文件后续 pnpm 命令均在 `web/` 执行**；Make 命令在仓库根执行。不要让本机 Vite 与 Compose 的 Web 容器同时占用 5173。

## 环境变量

浏览器请求和 SSR 请求走不同链路：浏览器使用同源路径，经 Vite / 生产反向代理转发；SSR 直接访问后端。更换 API 地址时，应同时核对代理目标和 SSR 地址。

| 变量 | 用途 | 本地示例 |
| --- | --- | --- |
| `VITE_API_BASE_URL` | 浏览器 API 基础路径 | `/api/v1` |
| `VITE_API_PROXY_TARGET` | Vite 转发 `/api`、`/uploads` 的目标，不含 API 前缀 | `http://localhost:9090` |
| `VITE_SSR_API_BASE_URL` | SSR 直连 API 的完整基础地址 | `http://localhost:9090/api/v1` |
| `VITE_SITE_URL` | SEO 与 OpenGraph 使用的站点地址 | `http://localhost:5173` |
| `VITE_GOOGLE_CLIENT_ID` | Google OAuth 的公开 Client ID | 按应用配置 |
| `VITE_GITHUB_CLIENT_ID` | GitHub OAuth 的公开 Client ID | 按应用配置 |

`VITE_` 配置可能进入浏览器构建产物，**不能放客户端密钥、PAT、站点音乐凭据或数据库密码**。SSR 的 API 地址优先读取 Node 进程中的 `VITE_SSR_API_BASE_URL`，可在运行时覆盖；浏览器端配置随构建固定。开发环境变更后重启 Vite。

## 常用命令

| 命令 | 用途 |
| --- | --- |
| `pnpm dev` | 启动 Vite 开发服务 |
| `pnpm generate-routes` | 通过官方 `tsr generate` 生成路由树 |
| `pnpm typecheck` | 生成路由后执行 TypeScript 检查 |
| `pnpm check` | Biome 代码与格式检查 |
| `pnpm check:colors` | 检查新增颜色违规与白名单增长 |
| `pnpm format --write .` | 写入 Biome 格式化结果 |
| `pnpm test` | 生成路由后执行 Vitest |
| `pnpm test:contract` | 执行 Playwright 浏览器契约 |
| `pnpm build` | 生成路由，构建客户端与 SSR 服务端 |
| `pnpm build:analyze` | 构建并输出体积分析报告 |

脚本定义在 [package.json](package.json)。不要直接调用 `vite build` 绕过项目脚本的路由生成步骤。

## 路由

路由文件在 [src/routes/](src/routes/)，应用路由器在 [src/router.tsx](src/router.tsx)，根布局在 [src/routes/__root.tsx](src/routes/__root.tsx)。路由层组合页面、加载数据和处理访问条件；主要业务实现放在 feature 中。

`src/routeTree.gen.ts` 是本地生成物，不提交 Git，也不复制进开发容器。只修改路由源文件，再运行 `pnpm generate-routes`；开发时的路由监听由 Start 插件处理。缺少根路由或路由冲突会让生成命令失败，不能用旧生成物继续构建。SSR 类型在 `router.tsx` 显式登记，不依赖 CLI 附加声明。

### 页面入口

| 路由 | 页面 |
| --- | --- |
| `/` | 首页与发布物入口 |
| `/blog`、`/blog/series`、`/blog/archive` | 共用博客布局的文章、系列与归档视图 |
| `/blog/:slug`、`/blog/series/:slug` | 文章阅读与系列目录 |
| `/journal`、`/journal/:id` | 手写手记时间线与详情，不混入仓库更新；旧 `/notes` 地址保留 301 |
| `/galleries`、`/galleries/:slug` | 图集流与详情 |
| `/tweets`、`/tweets/:id`、`/tweets/topics/:tag` | 时间线（最新／热门／有图）、推文讨论与话题 |
| `/projects`、`/projects/:slug` | 项目与路线图；列表封面优先使用项目配置，缺图时可用该项目的画板插画 |
| `/chat` | 私聊、房间与频道 |
| `/users/:username`、`/users/:username/usage`、`/settings` | 公开主页、本人用量与个人中心（资料、安全） |
| `/chat/personas`、`/about`、`/friends`、`/changelog` | 公开人设、关于、友链与更新日志 |
| `/login`、`/register`、`/forgot-password` | 认证流程 |
| `/admin/*` | 内容与站点管理 |
| `/draw`、`/admin/draw` | 独立幸运抽签页与后台抽签配置 |
| `/projects/violet/docs/editor`、`/projects/kanban/docs`、`/projects/inkline/docs` | 项目文档、编辑器手册与独立工具工作台 |

旧人设与工具文档地址会永久重定向到新址。`/lab`、`/pet`、`/ui` 不再是公开入口。宠物 SDK 与内部演示保留，仅内部调试需要 [kodama](https://github.com/VOD-Studio/kodama) 和 `pnpm pet:sync`；脚本默认读取并排检出的仓库，可通过 `PET_REPO` 指定。

`/galleries` 从已发布快照读取总数和精选，按首次发布时间取最新相册，剩余相册以游标分页展示。封面组合在公开页和编辑器预览中共用，图片不足时按实际数量重排；地点是相册版本的可选字段。点击整张相册卡进入详情，逐张查看仍使用现有灯箱。

`/friends` 默认按服务端保存的最近 RSS 发文排序，支持真实分页。站点不可达、未提供 RSS、暂时抓取失败与成功但无文章分别显示。页面下方可逐项复制本站资料并提交申请；已登录使用账号邮箱，匿名通过验证码申请，均需后台批准才公开。

`/about` 的园丁使用站点身份投影；版本区链接现有公开 Releases；项目区使用路线图摘要和事项筛选入口。版本及项目查询独立于首屏正文，站长已有的「关于」区块配置继续生效。

博客浏览通过路径区分视图，查询参数只保存标签、来源与页码。文章和系列支持 `tag`、`source=original|repost`、`page`；归档只接受 `tag`，进入归档时清除来源和页码。筛选在服务端完整数据集上执行，系列按其公开章节匹配，章节数仍是全书公开章节总数。

`routes/blog/_browse.tsx` 持续挂载标题和工具栏，叶路由只替换结果区域；三个浏览路径之间不启用整页转场，详情页转场不受影响。SSR 输出当前页内容，归档首年直接可读，其余年份按视口或年份锚点加载。

旧 `/series` 与 `/series/:slug` 分别 301 到 `/blog/series` 与 `/blog/series/:slug`，保留查询参数和片段；资源 API 仍为 `/series`。`/blog/archive` 保持原址。`series` 为博客目录保留 slug，新文章使用该 slug 时沿现有冲突规则分配后缀；上线前须检查存量文章是否占用该地址，不自动改写已有文章链接。

博客下拉与页内切换统一使用「文章／系列／归档」；系列不再出现在「更多」。桌面导航、移动端展开菜单与命令面板共用同一配置，页脚的「长卷连载」直接进入 `/blog/series`。

后台分为「概览／内容／互动／资源／管理」。从其他页点击「概览」直接进入 `/admin`；已在概览时，收起的分区轨或窄屏顶栏可再点同一图标打开「今天」摘要。「今日浏览」是读数，日程和待办可跳到对应列表。其他分区只切换导航面板，不改变当前页面；桌面收起后悬停可预览、点击可钉住，按 Esc 收回。窄屏从顶部打开同一份栏目，写文章时的展开状态不覆盖普通页偏好。系列、权限定义、实时状态、MCP 和审计沿用原书签与各自授权。

收起后连续悬停不同分区，同一张浮卡移到新按钮；在浮卡内换行，只有高亮底色移动。鼠标点收起不自动显示展开提示，键盘收起后焦点留在展开按钮。开启减弱动态时直接定位。

文章后台默认每页 50 篇，直接在表格最左侧拖动把手排序；只交换当前可见且同属置顶层的文章位置，不影响页外文章。保存期间锁定拖动，失败恢复原顺序并解除锁定。已发布文章进入公开阅读地址，草稿等非公开文章通过受保护的后台详情接口预览。

点击浏览数字（包括零次）可分页查看实际保存的访问时间、IP 与 User-Agent。弹窗分别展示累计浏览量和可查询记录数，不补造历史记录；展开 User-Agent 可查看全文，切换文章重置分页并隔离缓存。浏览记录要求 `post:view`，排序与置顶要求 `post:publish`。

滚过时间线顶部的发布框后，已登录用户可用右下角「写推文」继续编辑同一份草稿，不必返回顶部。

推文详情的正文、互动与评论跟随整页滚动。桌面作者与引用栏吸顶，仅在内容超过可视高度时独立滚动；窄屏按正文、评论、侧栏顺序阅读。

## 数据与认证

路由查询中的 `tag` 始终按文本编解码：`2026`、`1e3`、`null` 等合法 slug 不转换为 JSON 数字或空值，canonical 与浏览器导航使用相同原文。其他查询参数保留 TanStack 的类型化解析。

### SSR 与查询缓存

TanStack Query 管理服务端数据。`getRouter()` 在服务端为每次请求创建独立 QueryClient，浏览器复用 `clientQueryClient`；Router 负责将服务端查询结果交给客户端，不在其他 Provider 里再建一份缓存。

Zustand 用于需要跨组件共享的客户端交互状态，不替代服务端查询。修改数据后使用所属模块的查询键失效缓存。已展示的 SSR 正文不应在客户端接管或后台刷新时退回骨架。

### HTTP 与会话

[shared/api/http.ts](src/shared/api/http.ts) 集中配置 API 地址、Cookie、CSRF、错误翻译与响应解包：业务代码使用解包后的 `data` / `pagination`，不重复处理后端信封。SSR 请求转发 Cookie 时创建当前请求专用的客户端，不把用户凭据写进进程共享实例。

| Cookie | 前端处理 |
| --- | --- |
| `violet_session` | HttpOnly，由浏览器发送，不在脚本中读取 |
| `violet_csrf` | 写请求由 HTTP 客户端回传 `X-CSRF-Token` |
| `violet_uid` | 可读用户标识，不作为权限判断依据 |

SSR 通过 `/auth/session` 只读探活，不续期、不写 Cookie。客户端会话查询、登录弹窗及失效处理复用 `shared/api/` 与 `features/auth/`，不要在单个页面另做一套登录状态。

登录、注册和找回密码共用账号页面布局。邮箱验证码使用组件库的六格输入和重发控件；登录仅在公开配置确认可用后提供第三方入口。注册、重置及 GitHub 整页回调保留经校验的站内回跳地址；旧 `/profile` 永久跳转到仅本人可访问的 `/settings`。

推文的全站、话题与个人时间线向所有人开放，但点赞状态随访问者变化；登录、退出或会话失效时重新读取这三类列表，不沿用上一个访问者的点赞状态。

### 个人中心

个人中心在桌面使用纵向页签，窄屏切换为横向页签。资料卡中的姓名链接进入公开主页，旁边的外跳图标与悬停、键盘聚焦提示标识这一入口。

公开 `/users/:username` 的动态、文章、推文、评论和批注共用服务端可见范围；分类与游标在地址中保存，逐日活跃格使用 UTC 日期，可用方向键选择。常读仅取本人主动公开的主题。横幅和资料编辑只对本人提供，私信仍走现有登录和会话权限。

### 个人用量

`/users/:username/usage` 仅本人可见，入口是自己公开主页资料栏的「用量」；未登录跳转登录页，路径用户名与登录用户不一致时按未找到处理。页面展示当前账号的 OMP 请求数、token、缓存率、生成速度、错误率和 API 等价成本，并提供 7 / 30 / 90 天窗口、UTC 每日请求趋势与模型分布。成本以 USD 估算，不代表订阅实际账单；总 token 不重复计入推理 token。

页面客户端渲染，进入后通过 Session 请求 `/omp-usage/summary`、`/omp-usage/models`、`/omp-usage/timeseries`。查询按账号、会话版本和窗口隔离，统一标记 `meta.sessionScoped: true`；登出或会话失效时取消请求并清除缓存，不发送可选用户 ID，也不通过 SSR 预取私人用量。

空记录的「接入 OMP」面板直接提供原生 Marketplace 安装命令与本站配置模板，无需跳转文档；令牌不在面板中填写或保存。访问令牌表单的「用量上报」分组可单独选择 `usage:write`；该权限仅用于客户端上报，不授予读取其他用户统计的能力。[扩展指南](../docs/guides/omp-usage.md)补充升级、卸载与环境变量配置。

### 上传与素材库

上传展示复用 `@violet/ui` 的 UploadDropzone、UploadTile 与 UploadQueue，站点调度器保留服务端并发、限流恢复和取消确认。素材管理页用按钮或全页拖放选择文件，进度面板固定右下；图片先显示本机预览，队列停止执行后批量刷新素材目录，也可提前展示已成功项。收起不取消，关闭须确认并等待未完成项的取消结果。图库、人设与表情仍逐项接收成功结果。

## 模块定位

站点聊天的联邦设置放在 `features/chat`，由会话资料提供打开跨站、邀请和跨站私聊，隐私设置在「我的聊天设置」。机器人的权限申请与执行确认由 `FederationCard` 接入 [`@violetjs/kizuna`](https://github.com/VOD-Studio/kizuna/tree/main/packages/kizuna) 的 `<kizuna-card>`，各网站共用同一套界面；MofuBot 自己窗口里的确认不经过它。聊天后台的四页（频道、跨站、灵伴、徽章）都在 `features/admin-chat`，共用 `ChatAdminPage` 的湖面底和 `EditableRow` 的就地编辑；跨站页入口为 `/admin/chat-federation`。

开发时先区分页面装配、业务功能和共享能力，再找对应目录。下表是常用入口，不是逐控件行为清单。

| 改动范围 | 主要位置（`src/` 下） |
| --- | --- |
| 文章列表、阅读、归档、系列 | `features/posts`、`archive`、`series` |
| 富文本、内容块、手册 | `features/editor`、`article-rich-content`、`editor-docs` |
| 笔记、图集、人设 | `features/note-browse`、`gallery-browse` / `gallery-editor`、`persona-browse` / `persona-editor` |
| 批注、推文、聊天、通知 | `features/comments`、`tweets`、`chat`、`notifications` |
| 登录、个人资料与本人用量 | `features/auth`、`profile`，共享用户模型在 `entities/user` |
| 项目与路线图 | `features/projects`、`admin-projects` |
| 上传、媒体与表情 | `features/upload`、`media`、`emojis`、`customemoji` |
| 站点音乐 | `features/admin-music`、`music-player`，共享模型在 `entities/music` |
| 幸运抽签 | `features/lucky-draw`（公开 `/draw` 与后台 `/admin/draw`） |
| 实时状态（Nowbeam） | `features/presence` 管数据、暂停超时与到药丸/卡片的映射，`admin-presence` 管后台；药丸与站长卡片的展示层在 `shared/ui/site-navbar`、`site-profile`，由 `widgets/Header/HeaderLogo` 接线，移动端底部岛同样读 `useLivePresence` |
| 窗（全站背景） | `features/window-backdrop`，由 `widgets/SiteBackdrop` 与季节装饰叠放；后台配置在 `/admin/settings/window` |
| 网页链接预览 | `entities/link-preview` 管请求与回填，`shared/lib/linkify` 识别正文 URL，`@violet/ui` 提供展示组件 |
| 明暗外观切换 | `features/appearance`，SSR 与 cookie 桥接在 `shared/` |
| 主题切换 | `features/theme-switcher`，预设、偏好解析与 SSR 在 `shared/` |
| 四季装饰与图层控制 | `features/seasonal-decor`，入口在 `theme-switcher` 与命令面板 |
| 人设后台 | `features/admin-ai`（`/admin/personas`），接口复用 `persona-editor` |
| 管理后台 | `features/admin-*`（含内容风控 `admin-moderation`），公共后台布局与表格在 `admin-layout` / `admin-shared` |
| 后台手记 | `features/admin-notes`（`/admin/notes`）：上方快记卡按类型换提示、显示今天已记条数，存草稿或记下（发布），「完整编辑」打开抽屉；清单按手写类型计数筛选、按标题或正文搜索，展示摘要、踩坑是否解决与关联项目，行尾菜单可编辑、标为已解决、转成文章、删除；仓库进展复用公开时间线接口，只读展示 |
| 成员与权限 | `/admin/users` 与 `/admin/roles` 共用 `features/admin-users/ui/PeopleTabs` 下划线页签（带数量）；用户格列出登录方式（来自 `login_methods`），不展示没有数据来源的最近活跃，角色在行内改（`UserRoleCell`），行尾菜单含退出所有设备、禁用与注销（`UserRowMenu`）；角色页左边角色清单、右边按对象 × 动作勾选授权并分角色保存（`features/admin-roles/ui/RoleGrantEditor`），权限定义在 `/admin/permissions` |
| 后台推文 | `features/admin-tweets`（`/admin/tweets`）按全部、我的、读者的（含机器人）、已隐藏、含外站转发分组；外站转发分列本站转发者与 X 原作者，互动只算本站。作者可删自己的推文，删他人推文与下架共享原文需 `tweet:delete-any` |
| 运行策略与代码执行 | `entities/runtime-policy`、`entities/code-runner`、`features/admin-settings` |
| 灵伴 MofuBot | `widgets/MofuBot` 加载聊天窗口脚本，接入身份、操作确认、站内跳转与明暗外观，并把站点配色交给窗口；`entities/mofubot` 的确认卡片用于聊天室代办，聊天里的 `/chat/confirm/{id}` 链接会显示成它；`features/admin-chat` 的 `MofuPage` 是后台的连接状态与站内账号页。窗口自身的源码在 [`mofubot/web`](../mofubot/web) |
| 设置分类 | `features/admin-settings/model/categories.ts` 把现有子路由与实时状态、MCP 接入映射到八个分类，`ui/SettingsFrame` 渲染左侧分类与分类内页签；凭据字段用 `CredentialField`，只显示是否已配置，留空保留、开关清除；各页改动后底部出现 `ui/SettingsSaveBar`（几项没保存、放弃、保存，⌘S 保存），不再在标题区放保存按钮 |
| 公开站点身份模型与查询 | `entities/site-identity` |
| 首页与阅读页组合 | `widgets/`；首页是 `widgets/Home`、`Header/LakeBar` 与 `Footer/LakeFooter` |
| 顶栏、移动端底部岛与页脚 | 展示层在 `shared/ui/site-navbar`、`site-island`、`site-footer`（props 驱动），接线层在 `widgets/Header`、`widgets/Footer`；一级入口与登录态可见性在 `shared/config/nav.ts` 的 `getNavItems` |
| 消息铃铛（通知与聊天面板、新消息轻提示） | 展示层在 `shared/ui/message-panel`（面板、通知行、聊天行、轻提示）；`features/notifications` 取通知并整理成行（`lib/notice-entry`），`features/chat` 提供会话行与新消息提示的数据；`widgets/Header/HeaderMessages` 把两边合流进铃铛，`HeaderChatToast` 挂提示，后台顶栏的铃铛只有通知 |

只在一个 feature 内使用的实现留在 feature。第二个 feature 需要同一业务能力时，提到 `entities/`；站点专用基础能力放 `shared/`，通用 React 组件放 `packages/ui/`。不要让 `shared` 反向导入业务 feature。

站长药丸与资料卡共用服务端公开身份；头像优先使用公开人设原图，再取站点身份里的头像。两处复用 Avatar 的中性底色和姓名首字占位，图片加载失败不切换为另一套图标。

公共页头由 `HeaderActions` 用一个 `MorphingPopover` 编排季节、消息和账号面板，`MorphingPopoverAnchor` 测量整枚右胶囊；展开及收回期间隐藏原胶囊，结束后焦点返回实际触发按钮。未读徽标附着在铃铛右上角，铃铛区域为 `9`、`99`、`99+` 预留空间，不覆盖相邻头像。`features/notifications/hooks/use-notification-panel` 只提供消息数据与动作，后台 `NotificationBell` 仍使用 `shared/ui/message-panel/MessageCenter` 的独立 popover。

中央导航保持一致的左右内边距，普通态标签最多显示两个字符；长名称显示为「编辑…」，完整名称保留在可访问名称与悬停提示中。分组入口始终预留“两字＋省略号”的标签空间及箭头间距，“更多”“项目”“编辑…”切换时按钮宽度、图标和箭头位置保持不变。未匹配导航项的页面同样在收起时隐藏文字，保留图标与可访问名称。导航标签的 TooltipProvider 由 SiteNavbar 自己提供，宿主无需补全上下文。

`widgets/CommandPalette` 将页面路径写入 `CommandItem.keywords`：输入 `/blog/series` 仍能定位“系列”，但路径不再作为结果行尾注。可执行项的回车提示与子菜单箭头由 CommandList 统一呈现，站点不为这些入口虚构独立快捷键。

博客普通卡片与精选卡片在 hover 时仅将封面图片放大 5%，相框与命中盒保持不动；系统或站点开启减弱动态时不放大。`e2e/hover-stability.spec.ts` 在真实 `/blog` 页面按帧验证边缘悬停稳定性。

博客瀑布流按卡片实测高度填入最短列，桌面、平板、手机分别使用三列、两列、一列；宽度、图片或字体变化后重新测量，不改变文章的 DOM 与键盘阅读顺序。SSR 与禁用 JavaScript 时保留可读的响应式网格。

首页由 `widgets/Home` 组合：四块内容各自查询，首屏和「最近写的」从同一页文章里取。服务端把数据都取好再出首帧，站内跳转不等数据；一块没读到只在原处提示并重试。首页自带顶栏 `widgets/Header/LakeBar` 和页脚 `widgets/Footer/LakeFooter`，根布局不再给它套公共页头和页脚；两种顶栏共用 `use-header-session` 的事件流、未读与登出，同一页只能挂一份。首页的 ⌘K 打开顶栏里的搜索，其他页面仍打开命令面板。

首页的几块水面都放在 `WaterStageProvider` 里，共用一个时钟、天色和水波：湖面垫在整页后面，首屏封面的倒影和页脚各是一块画布。盖住湖面的内容滚到顶、标签页隐藏时停止绘制，减弱动态时只画静止的一帧。页脚离视口两屏多才下载画面和文章。

链接预览先显示 SSR 快照；客户端按规范 URL 共用缓存，只轮询服务端明确标记为 pending 的链接，完成、失败或离开页面后停止。首个消费方是推文；其他 feature 复用 `entities/link-preview`，不要在 `shared` 里导入推文 DTO。

网页预览加载与失败使用同一 `LinkCard`：读取中显示骨架与来源，无法读取时显示可点击的网址，长地址只缩短显示文字。相邻轮询合并查询；本站限流且指定恢复时间时，等到该时间再查一次。外站明确不可用时停止查询。`LinkPreviews` 与 `GitHubProjectReference` 支持 `compact` 嵌入模式，由消息等宿主控制外部间距；文章流默认布局不变。

### 音乐播放器接入

站点使用 `@violetjs/kite-player` 的自定义 `DataSource`，对接本站 `/api/v1/music/**`，不改用包内直连外站的数据源。公开歌单按页载入；凭据模式变化时重建队列，刷新恢复队列与进度但不自动播放。

没有公开歌单时仍初始化单曲数据源，但不显示空播放器；歌曲卡调用共享实例的 `playTrack(id)` 后才出现播放控件。歌单正在加载时收到单曲播放请求，初始歌单不得覆盖已开始播放的队列。

播放器通过公开 `position` 属性默认靠左，并以 `initial="orb"` 首次载入即收成圆盘，点击后展开；该属性只在挂载时读取一次，页面向下滚动时仍按 `collapse` 默认值自动收起。宿主只设置 `--kite-blob`、`--kite-blob-icon` 按钮颜色和层级、边距、移动端导航避让，保留播放器原生外观与开合动效；不要通过部件 CSS 重写圆角、阴影或动画。

升级播放器依赖时同步 `pnpm-workspace.yaml` 中 `minimumReleaseAgeExclude` 的精确版本，并验证生产 Docker 构建；其余依赖保留默认的 24 小时发布冷却期。

### 编辑器与正文渲染

编辑器和阅读端共用内容格式契约，源码模式与富文本维护同一份文档。内容块、Markdown / HTML 往返、脚注、图表导出等细节维护在[编辑器手册](src/features/editor/docs/README.md)，不在本 README 复制功能规格。

修改内容块时同时检查编辑预览与阅读渲染。可运行代码依赖服务端有效策略；项目卡片与路线图读取当前项目数据，而非在文章里保存一份静态副本。

代码展示统一使用 `@violet/ui` 的 `CodeBlock`、`InlineCode` 与 `CodeBlockOutput`。`shared/ui/markdown-preview` 解释文件名、标行与围栏载体，`entities/code-runner` 注入运行策略、执行流和本机 Vim 偏好；阅读页草稿不回写文章。作者编辑仍由 Tiptap 管理，同一份元数据经 Markdown、HTML 与后端转换保留，不复用阅读页的 CodeMirror 实例。

阅读端的正文引用装饰不参与无障碍朗读，出处保留引用语义；提示块与普通引用独立呈现。

#### 阅读端加载边界

文章详情的路由参数、SSR loader 与 SEO 留在 `routes/blog/$slug.tsx`，阅读界面经 `widgets/BlogDetailPage` 的公开入口组合各 feature。浏览量登记复用 `features/posts/api/mutations` 的 `useIncrementView`，不在组合层拼接业务接口；mutation 状态变化和评论开关不重复提交统计，统计失败不影响正文，HTTP 客户端既有重试策略保持不变。

正文与标题始终由 SSR 输出，不做整篇虚拟化。`useViewportPreparation` 共用视口观察器，按约一个视口的提前量启动代码、图表、大公式和所属手绘外框；准备后保持挂载，滚出再返回不会重建已完成结果。行内公式保留稳定的 LaTeX 语义载体，不逐个设置观察器。`scheduleEnhancement` 分批执行重计算，可见内容优先；外框只在尺寸、圆角或 seed 改变后重画，换色沿用 `currentColor`。

Shiki 初始化、语言准备与分词由 `@violet/ui` 的代码块在按需创建的 Web Worker 中执行，取消的调用丢弃晚回结果，增强失败保留原文。Mermaid 使用独立串行队列，模块与字体下载不阻塞其他增强；图表测量与 SVG 处理仍在主线程，字体与 Inkline 准备完整后再展示。

`createAsyncLoader` 统一模块与初始化任务的并发复用、成功缓存和失败清理，不自动重试、不用于参数化业务查询。富内容失败只显示局部反馈，源码与正文继续可读。同 URL 的模块下载失败可能被浏览器缓存，此时提供重新载入页面；样式下载与渲染失败支持局部重试，样式恢复以新 `<link>` 的 `load` 事件确认。

展示图片由 `shared/lib/image-url` 按视口与 DPR 生成 `picture` 候选，不声明未经素材元数据证实的像素描述符。仅处理本站 `/uploads/` 地址，外链与动图保持原有语义。`CroppedImage` 按容器、DPR 与作者选区计算需求，不叠加服务端居中 `thumb`；同一源图固定首次几何基准，充足候选不降档重下。`ArticleImage` 保留作者尺寸、原生懒加载与异步解码；未知固有尺寸时只提供最小占位，不保证零布局偏移。灯箱占位复用已选候选，预览与下载仍用原图。

灯箱的缩略图列表覆盖全部原图，不设十张上限；缺少独立缩略图时逐项回退到原图。窄屏列表横向滚动，切图后保持当前项可见。

灯箱通过 `wheelAction` 区分快速阅读与图片检查：默认 `close`，一次滚轮输入触发完整退出，不再按滚动距离逐步缩小；`zoom` 连续调整 50%–300% 倍率而不关闭。正文与图片网格使用快速阅读模式，文件图片预览和媒体查看器显式使用检查模式；工具栏与缩略图列表不触发滚轮关闭。

`formatDate` 支持显式 IANA 时区；文章发布时间与修订日期使用 `Asia/Shanghai`，SSR 与浏览器使用同一输入与时区。纯 `YYYY-MM-DD` 按日历日期保留，不套用时区偏移；未指定时区的既有调用行为不变。

文章目录将跟随目标限制在真实滚动范围内；进度、轨迹弹簧与展开状态收敛后停止排帧，滚动或尺寸变化再唤醒。正文尺寸读取与 SVG 写入分开，已完成几何不重复写入；目录滚动层为聚焦环保留空间。

评论区接近时加载，抽屉首次打开时加载并保留实例；划线工具加载期间保留原生选区，绘制完成后再接管高亮。段评加载或失败时仍可关闭，失败不替换正文。Google SDK 随登录入口准备，就绪前禁用对应按钮，失败保留表单与其他登录方式。文章方向键不接管灯箱等模态对话框内的交互。

文章浮动操作组通过 `data-annotation-occluder` 声明遮挡范围。触屏段评入口仅在实际重叠时移到段落下方、操作组左侧；滚动与尺寸变化后重新定位，入口保持在正文范围内。触屏点按取消旧悬停任务，兼容鼠标事件不触发收起；真实鼠标或笔移动仍可接管入口。

## 样式与组件

全局入口是 [src/styles.css](src/styles.css)：Tailwind v4 后导入 `@violet/ui/styles.css`，再加载站点主题与转场。

| 样式内容 | 归属 |
| --- | --- |
| 生成色阶、基础语义 token 与通用组件 CSS | `packages/theme/` 生成算法，`packages/ui/` 构建期接入 |
| 站点字体、装饰与主题适配 | `src/styles/` |
| feature 私有样式 | 所属组件旁的样式文件 |

站点采用单一材质：页面铺纸面，内容浮在纸片上，可输入的地方是凹陷。主要动作全站取墨色，季节色只做装饰、进度与选中点。Button 悬停使用 `primary-hover`，链接、选中、焦点、进度、装饰和分类各有独立语义。通用组件从 `@violet/ui` 使用；组件的公开入口与成熟度以 [component-manifest.json](packages/ui/component-manifest.json) 为准。
包颜色由 `pnpm --filter @violet/ui sync` 生成、`check` 校验。人设身份色只在 `.identity-theme` 内生效，修改种子后运行 `pnpm colors:persona`，`pnpm check:persona-colors` 校验提交的静态 CSS。四季预设主题的种子色与旋钮在 `src/shared/lib/theme-presets.ts`，修改后运行 `pnpm colors:themes` 重新生成 `src/styles/theme-presets.generated.css`，`pnpm check:theme-colors` 校验；每季一个 `[data-theme]` 规则，只含品牌与中性色阶，状态色与分类色沿用默认色板。

站点公共层提供 `shared/ui/announcement-severity` 状态色和 `shared/hooks/use-banner-ticker` 轮播节拍。终端、阅读进度等公共界面只消费用途语义色。

站点线框图标直接取自 `lucide-react`；应用文档外壳使用原生 `LucideProvider` 设置默认 16px / 1.75 线宽，根级异常页也在其范围内；斜杠菜单的独立 React 根单独传入同一组默认值。显式小图标通过 `@violet/ui` 的 `iconProps(12或14, 非尺寸类名)` 同时指定尺寸与 2 线宽，不再只用 `size-3` / `size-3.5` 缩小图形。该入口附带 `v-icon` 标记，保证 Button、Input、菜单等控件槽不覆盖显式档位；Provider 只传默认尺寸和线宽，不向所有图标注入这一标记，以保留大号控件自己的图标档位。规范档为 12 / 14 / 16 / 18 / 20 / 24，同一工具栏采用同档；品牌标志、季节图形与插画保留各自造型。只有图标的按钮提供动作名 `aria-label`，原有 `title` 保留作补充；已有可见文字、读屏文字或显式名称时不重复添加。完整契约见 [Icons 图标](packages/ui/docs/components/icons.md)。

图标与文字的相邻间距为普通按钮 8px、菜单项 12px、元信息 4px。SDK 按钮和菜单已提供对应 gap，不在子图标上叠加 `mr-*`；自定义行只调整这对图标与文字，不改组间留白或插画的光学校准。

正文编辑内核位于 `shared/ui/rich-text-input`，统一处理光标、提及与图片占位符；只接收显示模型和回调，不导入业务实体或 feature。表情实体到显示模型的投影在 `entities/emoji/lib/inline-emoji`，评论与聊天分别注入选择器、上传和业务上下文。图片和颜文字按显示模型区分，不通过方括号猜测；颜文字保留原文并插入文本节点。工具栏取得焦点后仍在保存的编辑区选区连续插入表情，不抢回焦点；跨编辑区的选区不会删除外部正文。

提及药丸支持退格整体删除，自动补入的末尾空格随药丸一同移除。编辑层只扩展原生选区，实际删除与撤销沿用浏览器，不接管普通文字退格或输入法合成。

`RichTextInput.initialImageUploads` 恢复输入区重建前持有的上传任务，保留本地图片占位符并复用进行中的请求或已完成结果。缓存草稿的消费方须在输入区卸载期间持有任务，清空草稿时释放引用。

同行输入复用 `@violet/ui` 的输入外壳与按钮：`renderInlineActions` 注入两侧操作，`inlineHeader` 承载引用或分享预览。提及候选通过 Popover 挂到输入框上方，不进入输入布局；单行时按钮垂直居中，多行时操作留在末行区域，正文独立滚动。

全屏工作区由 `shared/hooks/use-visual-viewport` 将 Visual Viewport 的高度与偏移写入根容器；不支持该 API 时使用 `100dvh`。页面缩放不当作软键盘收缩处理，普通路由不锁定高度。

弹窗和侧栏关闭时只切换 `open`，外壳和正文由组件的 Presence 保留至退场结束，不在同一次更新里条件卸载或清空展示对象。普通编辑与确认上下文在下次打开时替换；设备凭证明文随退出内容卸载释放，签发结果不保留在 mutation 缓存中。

聊天工作区在桌面组合会话栏与消息栏，窄屏按选中会话切换列表和消息区。两栏复用 ScrollArea，消息与输入区共用响应式内边距；消息不足一屏时从底部排布，贴底时跟随内容和视口高度变化，主动上翻后不强制拉回。点击回应、消息菜单或操作浮层不取消追底，只有视口内的实际浏览手势暂停跟随。连续消息只在组尾常驻气泡外的时间和简短回执，逐条完整时间、阅读状态与成员名单由消息菜单提供；机器人卡片沿用同一底栏。操作入口位于气泡侧边，仅在悬停、菜单打开或键盘聚焦时显露，触屏常显。回应是挂在气泡下沿的小胶囊，底色和气泡一起由水形画出来，自己的回应用深色字区分；新回应从点的地方飞过去落成胶囊，取消时缩回气泡里。灵伴的气泡里只放它说的话，过程写在气泡下面的一行（`ui/BotFoot.tsx`）：做的时候说正在做什么，头像脚下有一小片水跟着换动法（`lib/brook.ts`）；写完收成小结，点开在下面展开每一步（`ui/BotTrail.tsx`），再点一步在侧栏放大看，那里的图标与动作在 `ui/agent/` 和 `styles/agent.css`。同意、拒绝和现成的回答放在人的那一侧。群里太长的回复先露开头，「接着读」占满对话看；显示多少取自己的设置，没设过就用站长的默认值。会话列表可按未读、频道、群聊、私信筛选，别的会话里没发出的文字显示为草稿。加号打开「发起聊天」（`features/chat/ui/gather/`），从按钮处漫开盖住列表：选一个人是私聊，两个以上建群，也能按跨站地址找人；给群拉人复用同一层。频道筛选下列出还没加入的公开频道，点开就是真正的会话样子，只能看最近 30 条。左下角自己的头像打开聊天设置，提示音、浏览器通知、隐身和跨站地址都在里面。对话背景一直缓缓流动，由 `features/chat/ui/lake/` 用 WebGL 画：平时低帧率、低分辨率，点会话起水波时才提上去，切到后台就停；显卡用不了时露出底下的静止图。消息搜索位于头部，结果通过浮层呈现，不挤占消息视口。底部是 filled 输入框，图片与提及收进添加菜单，表情与发送常驻。会话资料（`features/chat/ui/details/`）和聊天外观用同一种侧栏：成员、图片、文件，房主和房管多一页管理；点成员出成员卡，禁言、移出都在卡里换内容。能做什么由 `lib/member-rights.ts` 一处决定。管理页（`ui/details/RoomManagement.tsx`）给房主和房管用，不能说话的原因由 `lib/speaking-block.ts` 判断，换成 `ui/BlockedComposer` 的一条说明。歌曲卡复用站点播放器。

增删历史消息的回应时，下方消息保持原有屏幕位置，新增高度向上消化；取消回应按相反方向回补，不跳到最新消息。高度补偿在绘制前完成，贴底容差内的原有余量也保持不变，避免先下移再回弹。

对方的发送者名称放在气泡第一行，贴纸和确认卡放在上方。灵伴回的那句话写在名字后面，紧跟着被回的消息时不写。网页、仓库、推文和歌曲卡片只有在发送者附上正文时才与正文共用气泡，否则独立展示。引用的消息、卡片自己的标题和内容不算配文。图片或视频的配文只有链接时，卡片也独立显示在媒体下方。代码块和卡片不被短正文挤成窄条。

视频统一用 `shared/ui/video-preview`：`VideoPlayer` 是播放器本体，`compact` 用在聊天消息里，`VideoLightbox` 是放大后的窗口，两者通过 `VideoSnapshot` 交接画面与播放位置，关闭时小窗口接着放。控件都是站点自己的，不用浏览器原生 `controls`。带 `EXCLUSIVE_MEDIA` 属性的语音和视频同一时间只放一个（`shared/lib/exclusive-media.ts`）。上传时由服务器记录视频宽高，消息先按比例占位；没有宽高的旧视频和外站视频按 16:9 占位，加载后不改高度。

从系统拖文件到会话任意位置、粘贴或用附件按钮选择，走的是同一个 `addFiles`：图片插进正文，视频和文件排在输入框上方，放进来就开始上传，点发送后每个文件各发一条，文字跟着第一条。拖动时会话分成两个落点，上面按图片和视频发，下面按原文件发；拖到会话外松手不会让浏览器离开本页。`useFileDrop` 只认系统拖进来的文件，页面里的图片和文字拖动不受影响。

发送失败在消息旁显示简短中文原因与重试入口。错误提示自带 TooltipProvider，不要求聊天路由或调用方额外包裹；键盘聚焦可查看完整原因，重试仍沿用原草稿和幂等键。

正在输入状态始终保留固定高度，不推挤消息区或输入框。

撤回自己的消息和管理员删除他人的消息都会让气泡碎成水珠，原处换成 `MessageNote` 的一行说明，并把前后的消息分成两组。撤回的文字只在本次打开的页面里留着，供「重新编辑」接到草稿后面。

消息菜单里要整个会话配合的动作由 `ConversationPanel` 通过 `MessageActionsProvider` 给出，不在自己会话里的消息（频道预览、外观小样）没有这些动作。转发窗 `ui/tools/ForwardDialog` 一次选至多 20 个会话，搜索时也能选没聊过的人；重试沿用同一个幂等键和已经建好的私聊，撤销逐条撤回刚发出的消息。

投票 `ui/PollCard` 点选项就投，再点收回，票数先在本地改好。跨站的群由持有站点计票，消息里没有 `mine`，投了只能改不能收回。

置顶条 `ui/tools/PinnedBar` 放在标题栏里，显示屏幕中间往上最近的一条置顶，点一下由 `useConversationScroll` 的 `jumpTo` 带到屏幕中间，再点就是再往前一条。没加载的置顶算在上面，跳过去时往前翻页。置顶的改动先写进查询缓存，别人由 `pins.updated` 事件得知。

聊天图片与图片表情共用灯箱，保留点击位置、缩略图和已知原图尺寸；关闭后回到原触发按钮。颜文字与 Unicode 表情保持文字，不变成图片按钮。

聊天优先展示 GitHub 仓库、X／Twitter 推文和网易云单曲的专用卡片。仓库和普通单曲链接缺少专用数据时尝试网页预览；X 原文不可用或单曲地址使用 `#/song` 且无法解析时，只显示带编号的原链接。裸 URL 不在卡片外重复显示，命名链接、正文、列表和引用中的链接保留；代码、Markdown 图片和未引用的链接定义不生成卡片。相同仓库与同一 X 推文的不同域名地址去重。聊天使用紧凑卡片，取消文章流居中限宽和外边距；正文链接和卡片支持右键、Shift+F10 的打开与复制，卡片内子链接优先复制实际目标。

| 已有组件类型 | 聊天适用方式 |
| --- | --- |
| GitHubProjectReference | 自动识别 GitHub 仓库 URL，读取公开仓库数据 |
| ExternalTweetCard | 自动识别 X／Twitter 推文 URL，复用服务端只读原文解析 |
| BilibiliVideoCard | 识别 BV、av 和 b23.tv 视频分享；点击后才加载官方播放器和当前视频的相关推荐。可切换视频或返回分享的视频，保留原分 P 和起播时间。需要登录、会员权限或站外无法播放时，请在 B 站观看 |
| 知乎链接卡片 | 按问题、回答、专栏文章读取公开页面信息；无法读取时保留内容类型、编号和原链接 |
| LinkPreviews / LinkCard | 其他网页 URL 自动预览；失败保留原链接 |
| TweetShareCard / MusicShareCard | 保留既有站内推文、歌曲的结构化分享，不额外猜测裸 URL |
| ProfileMention | 适合已有明确站内人物档案上下文的引用 |
| SocialLinksCard | 适合显式多链接资料分享，不凭单个 URL 猜测身份 |
| DialogueCard | 人工配置的文章对话，不作为聊天 URL 卡片再次嵌套 |

气泡里不放时间和已读。隔半小时以上没人说话，或离上次写时间满一小时，时间线里另起一行写时间；单条的时间在悬停和消息菜单里看。发送状态是气泡左侧涨满的水滴，上传百分比显示在旁边，失败换成重发按钮；读者头像停在同一位置，发送确认时不改变气泡尺寸与文字位置。消息旁的回复、回应、更多三个按钮对齐气泡下沿，旁边放不下时叠到气泡上方，只淡入淡出。右键、长按 420ms 或「更多」打开 `MessageMenu`：消息留在原地，四周变暗，回应托盘和菜单由 `lib/message-menu-position` 在消息四周找空位。触屏左滑回复；键盘用上下键在消息间走，回车开菜单，R 回复，E 回应。

换会话时，看得见的旧消息留一份在原处淡出，新的一屏从下往上依次浮上来；窄屏和连着快切时直接换。消息被删时碎成水珠（`lib/message-spray.ts`，画布挂在 body 上，不撑高列表），下面的消息由弹簧合拢；编辑保存和跳到某条消息时气泡抖一下。等待一律用 `ui/lake/WaterDots` 的三滴水，不用转圈。

消息搜索从搜索按钮处展开，边输边跳到最近的命中，回车往前、Shift+回车往后；由服务端在全部历史里找，翻到头再取更早的结果。跳到还没显示的消息时往前翻页，直到把它翻出来。命中文字用 CSS Custom Highlight 描出来（`lib/search-highlight.ts`），不改消息的 DOM。

输入栏变高变矮时底由弹簧跟上，差多少写在 `--composer-gap`，内容据此裁剪；待发的视频和文件排在正文上方，上传进度灌在文件纸或水滴里。

谁读到哪里由 `model/read-positions` 从 `/read-positions` 推导，`read.advanced` 事件就地更新，不重取消息。

气泡在 `ui/lake`：圆角 18px，同一个人连着说的消息隔 3px 并由水颈相连，最多五条，组尾靠发送者的一角收到 5px；自己的气泡按所在屏幕高度取渐变色，只更新看得见的气泡。选过的气泡只换这块水的颜色（`lib/bubble-tint.ts`），字、链接和里面的小卡片一起换，贴图款在第一条的外角上多一个装饰。

`features/chat/hooks/use-chat-draft` 在本次工作区内按会话保存正文、引用与上传任务，返回列表或切换会话不清空，离开工作区后释放。已读水位只由前台可见消息推进，聊天外观和详情遮挡消息时暂停；聊天 SSE 在其他页面由站点 Header 持有，在聊天页由会话列表上方的站点菜单（`widgets/Header/ChatMenu`）持有，两者不同时挂载。

聊天外观是从右边滑进来的一栏（`ui/SidePanel`，手机上只占下面一截），旁边的真对话就是预览：草稿写进 `model/appearance-preview`，自己的气泡、头像、徽章和背景马上换，没保存就关掉会还原。没开着会话时用几句示例消息代替。宽屏打开侧栏时对话由 `lib/side-room` 让出 336px，宽度只换一次，消息从原处滑过去。背景只存在本机，按账号分开；别的设备改过外观时留着这份，由用户选读新的还是用自己这份。

最近使用由 `entities/emoji/model/recent` 持有，评论、推文、聊天与回应共用本设备最近 24 项，只在真实选中时记录。跨标签页的更新和清空同步到已挂载入口，服务器不保存这份记录。

`entities/reaction` 持有聚合回应读模型与目标级乐观更新，`recent_users` 沿用后端公开的 `{id,name}[]`。回滚快照保存目标表情与原位置，恢复时不覆盖其它回应的并发更新。共享批量 Provider 明确区分范围内的结果、加载、错误与重试；范围内失败或缺项不拆成逐条请求，只有范围外的动态回复补单条。

`features/emojis/ui/EmojiReactions` 把系统目录接入 `ReactionBar`，完整选择器直接渲染 `EmojiPickerPanel`，不再套第二层浮层。以 `system:<ID>` 贯穿已选与最近项；选中时把被点的按钮一起交给宿主，聊天用它做飞行的起点。快捷条读取公共最近记录的前 8 个系统表情，不包含私人收藏。上限提示由宿主传入，不在目录适配层硬编码聊天规则。

文章评论通过 `CommentReactions`、推文评论通过 `TweetCommentReactions` 接入统一回应条，均不限制种类；最新/热门进入真实请求和完整查询键。添加与取消同步计数、GIF 和本人名单；失败只恢复目标评论的目标表情，回应与热门次序刷新完成前维持忙碌。访客可读推文的公开回应；点击已有回应提示登录，不显示添加入口。文章仍保留匿名黑洞规则。推文批量范围超过 100 个 ID 时分批读取。

文章与推文共用 `@violet/ui` 的评论壳，站点 `shared/ui/comment-section` 保留身份、时间、业务插槽及既有回复会话。展开分页由宿主传入本批起点，40ms 错峰不累计历史页；预览与刚提交的回复立即显示。

聊天用自己的 `MessageBuds` 画回应，添加入口在消息旁的按钮和消息菜单里，全部回应直接换行铺开。胶囊的长出、缩回和落水由 `features/chat/lib/timeline-motion.ts` 和气泡一起逐帧画，最后一个缩完才让出位置。失败回滚不覆盖其它消息或新消息；只读会话、待发送、发送失败和已删除消息保留现有人数，点了不会提交。

公告横幅与卡片共享公共状态色，不依赖实验页面。lab 的固定实验色与旧 utility 仅限 `.lab-scope`，包括其 portal 内容；离开实验路由后不改变正式页面。

### 颜色守门

`make web-lint` 依次执行 Biome、颜色守门，以及人设颜色与四季预设主题的生成一致性检查。检查范围是 `src/`、`packages/` 内的 TSX 与 CSS，包括未加入 Git 的文件；新增裸色值、Tailwind 原生色板类或旧颜色类会失败，输出文件、行号和规则。`hover:bg-primary/90` 等透明主色悬停、CSS hover 中相同的透明混色也会失败；主要动作用 `primary-hover`，浅选中反馈用 `selected-hover`。带 `-text` 后缀的角色颜色类（如 `text-destructive-text`）会失败，文字直接写 `text-destructive`；CSS 的 `color`、`caret-color`、TSX 行内样式的 `color`，以及 `text-[var(--primary)]` 这类任意值类读取 `--primary`、`--destructive` 等实色角色也会失败，应读 `--primary-text` 等文字档。非 hover 的合法透明语义颜色、注释、链接锚点和 CSS ID 不误报。

图表配置对象的 `color` 也会被检查；错误系列使用 `var(--destructive-text)`，保留错误语义并避免直接读取实色档。

[color-guard.config.json](color-guard.config.json) 维护扫描根目录与带理由的豁免：颜色算法包、vendor、lab、构建产物、`*.generated.css` 和组件清单生成的 CSS 入口。手写的主题 CSS 与色板不豁免。

[color-guard-baseline.json](color-guard-baseline.json) 记录现有违规的文件、规则、值和次数，不绑定行号。白名单只能删减，不能新增记录、增加次数或将额度移到其他文件；删除违规时须同步减少次数，归零则删除记录，不保留空闲额度。新增违规应改用语义 token，不重新生成或扩充白名单。

本地默认对照 `HEAD` 检查未提交改动；检查已提交的整条分支时，执行 `pnpm check:colors --base origin/release/3.0`。CI 的 PR 对照目标分支提交，push 对照推送前提交，精确提交验收对照其父提交。基准尚无白名单时，仅接纳配置中固定 `initialRevision` 已有的违规；不会将新代码自动计入存量。基准不可读会失败，需要先获取对应 Git 历史。

CLI fixture 使用临时 Git 仓库，可通过 `pnpm test scripts/check-colors.test.ts` 单独运行。

### 外观偏好

`shared/lib/appearance-cookie.ts` 提供 SSR 与客户端共用的外观解析规则：`appearance` cookie 保存已解析的 `light` / `dark`，有效期一年。只有缺少新 cookie 时才读取旧 `theme` 值；SSR 通过 `getSSRAppearance` 的响应头补写，客户端路由读取时也会补写。新 cookie 存在但值非法时按浅色解析，不回退旧值。

`next-themes` 的 `useTheme`、`setTheme` 等 API 与默认 localStorage 键保持不变，已保存的 `light` / `dark` / `system` 选择继续生效。

站点切换器与 hook 从 `@features/appearance` 引入 `AppearanceToggle`、`useAppearanceSwitcher`。Header、后台顶栏与命令面板共用这一入口。分段形态可通过 `showLabels` 展示文字并沿容器等分，使用单一 Tab 停靠与方向键换选；默认仍为紧凑图标形态。

### 主题偏好

主题偏好由 `shared/lib/theme-preference.ts` 解析，SSR 通过 `getSSRThemeState` 在 `<html>` 上输出 `data-theme`，首帧即为访客的预设主题；自定义主题按规范化后的种子色在 SSR 现算，内联进 `<head>` 的 `#theme-custom` 样式，`data-theme` 为 `custom`，`data-season` 仍给出偏好对应的季节；规则与术语见 CONTEXT「主题与色彩」。主题契约（`e2e/theme-contract.spec.ts`）覆盖「主题 × 外观 × 视口」的首帧与水合一致性，并在浏览器中实测关键文字组合的对比度。

公开页头以当季花形图标打开整枚右胶囊，内容由 `@features/theme-switcher` 的 `ThemePanel` 提供：顶部是带文字的明暗选择，其后是主题配色与装饰。面板采用中性底色、小色点与描边表达选择；跟随季节右侧的「此时」表示日历季节，不代表当前手选配色。自定义入口右侧放说明和箭头，由宿主挂载 `CustomThemeDialog`；编辑、取消或应用后仍可返回设置，Esc 逐层关闭取色器、对话框和外层面板。移动端底部导航的「更多」用 `ThemePicker` 承载同一份 `ThemeSettings`。面板内即时换色，不创建阻塞点击的整页快照；命令面板保留扩散效果。偏好 cookie 落盘且 DOM 更新后刷新路由上下文，`e2e/theme-switcher.spec.ts` 覆盖切换、刷新保持、键盘操作与自定义流程。

### 装饰偏好

装饰偏好由 `shared/lib/decoration-preference.ts` 解析，单独保存在 `decoration-preference` cookie：跟随主题、无或指定某一季。`resolveDecoration` 给出实际投放的季节，跟随主题时取预设主题的季节，自定义主题下为无。SSR 通过 `getSSRDecoration` 在 `<html>` 上输出 `data-decoration`（季节或 `none`），首帧即为访客的装饰。

插画、飘落与挂件的开关保存在独立的 `decoration-layers` cookie，SSR 输出 `data-decoration-layers`。关闭的图层卸载对应内容；插画与飘落同时关闭时，不保留空背景插槽。

装饰内容统一由 `@features/seasonal-decor` 投放：背景层是视口角落插画与飘落画布，组件挂件保留在顶栏三个胶囊与页脚。角落插画按自身边界径向淡出，飘落画布避开正文阅读带。插画用主题 token 混色、固定随机种子保证 SSR 与客户端一致；粒子先画进离屏精灵再贴图。背景仅在桌面公开页显示；隐藏、零尺寸、窄屏或离屏时停止逐帧绘制，减弱动态时仅显示静态画面。首页、工具与沉浸方言不显示装饰，`@violet/ui` 不依赖装饰实现。

桌面与移动端共用 `DecorationPicker`：先选择跟随主题、关闭或独立设置，仅独立模式展开四季。重新进入独立模式时恢复本次面板内最近的显式季节；首次使用取有效季节，没有有效季节时取日历季节。插画、飘落与挂件逐行配置；关闭装饰时禁用图层控件但保留偏好。命令面板仍可直接指定季节或关闭。各入口共用 `useDecorationSwitcher`，装饰变化不改主题；`e2e/decoration.spec.ts` 覆盖首帧、水合、偏好持久化、正文与页脚不位移、插画取景，以及换色后立即继续操作。

### 独立包与文档站

| 包 | 文档站 / 站内用途 | 开发依据 |
| --- | --- | --- |
| `@violet/ui` | 通用 UI 与主题，供实际业务页消费 | [架构](packages/ui/docs/architecture.md)、[组件设计](packages/ui/docs/component-design.md) |
| `@violetjs/kanban` | `/projects/kanban/docs`，项目路线图看板与画布 | [使用说明](packages/kanban/README.zh-CN.md)、[维护指南](packages/kanban/DEVELOPMENT.md) |
| `@violetjs/inkline` | `/projects/inkline/docs`，手绘工作台与文章图表 | [使用说明](packages/inkline/README.zh-CN.md)、[维护指南](packages/inkline/DEVELOPMENT.md) |
| `@violetjs/react-tweet` | 文章引用与推文页面 | [使用说明](packages/react-tweet/README.zh-CN.md)、[维护指南](packages/react-tweet/DEVELOPMENT.md) |
| `@violetjs/theme` | 构建期生成组件色阶与站点局部身份色 | [使用说明](packages/theme/README.zh-CN.md)、[维护指南](packages/theme/DEVELOPMENT.md) |

文档站复用包内正文与示例，不维护第二套 API 说明。修改包实现时按包内流程做构建和真实 tarball 消费验证；站点 workspace 能运行不能替代独立包验收。安装方式与发布状态见各包 README。

组件包当前契约与实现是组件层权威，页面设计稿只决定布局、内容与流程；已有组件必须复用，不为旧页面稿复制组件或倒退其行为。组件通过包内行为测试、工作区外真实 tarball consumer 与实际消费页的明暗、窄屏、键盘和减弱动态验收，不提供替代展示路由。

## 测试

### 单元测试

```bash
pnpm test
```

Vitest 使用 jsdom，配置在 [vitest.config.ts](vitest.config.ts)。站点、workspace 包和路由脚本的测试分别位于 `src/`、`packages/*/src/`、`scripts/`，测试文件与实现就近放置。

PR 使用 `scripts/ci-tests.mjs` 对照 merge base 生成影响计划：Vitest 按模块依赖选测，浏览器契约使用 `e2e/ci-test-map.json` 的业务映射；共享配置、删除文件或未知影响范围保守全量。主干始终全量。独立包保持各自验收边界，单测最多 3 片、浏览器最多 2 片，按近期成功运行的文件耗时中位数均衡分配。

在 `web/` 下生成并运行计划：

```bash
pnpm generate-routes
node scripts/ci-tests.mjs plan --base origin/release/3.0 \
  --history .ci-test-history.json --output .ci-test-plan.json
node scripts/ci-tests.mjs run --plan .ci-test-plan.json \
  --kind unit --shard 1 --report-dir .ci-test-reports
```

完整验证用 `--full` 替换 `--base`；浏览器分片改为 `--kind contract`，先执行 `pnpm build`。按计划中的非空分片逐一运行，每轮使用新的报告目录，避免旧成功结果遮住失败；SHA 或测试清单变化后须重新生成计划。`history --reports DIR --output FILE` 合并真实成功报告，失败与重试样本不写入耗时历史。PR 只读主干缓存，不发布其测量结果。

### 浏览器契约

```bash
pnpm build
pnpm test:contract
```

[playwright.config.ts](playwright.config.ts) 会启动测试 API（9410）和构建后的 SSR 服务（4173），不是连接线上业务环境。可在命令后指定用例文件，例如 `pnpm test:contract e2e/ssr-hydration.spec.ts`。

SSR 内容可见不代表客户端交互已挂载。需要交互的测试使用 [e2e/support.ts](e2e/support.ts) 的 `openClientPage` 等待客户端请求：公开页等顶栏的 `/presence/stream`，后台等 `/auth/me`；涉及页面 effect 的聚焦刷新再使用对应就绪辅助函数，不能仅凭文本出现就派发窗口事件。

懒加载浮层的外壳可见不等于表单可交互。验证输入浮层的外部关闭前，先等待输入区的可编辑或聚焦状态，再使用定位器点击明确的外部元素，不用裸坐标点击代替可操作性等待。若浮层支持离屏隐藏，关闭断言须确认 DOM 已卸载，不能仅检查可访问性树里不再可见。

主题单选组的键盘契约逐次等待对应选项获得焦点，再发送下一个方向键；随后验证 Space 选中与 Escape 关闭后的焦点恢复。

## 生产构建与部署

`pnpm build` 输出 `dist/client/` 和 `dist/server/`。生产由 `node server.mjs` 把 SSR Handler 接到 HTTP 服务，`PORT` / `HOST` 控制监听；静态资源、上传文件和后端请求由部署中的反向代理共同处理。单独启动 Node 入口不等于完整生产站点。

容器构建见 [Dockerfile](Dockerfile)，环境编排见[根 README 的生产部署](../README.md#生产部署)，版本发布与回滚见[发布手册](../docs/deploy/release-runbook.md)。前端对外地址和公开 OAuth Client ID 等构建参数变化后，需要重新构建客户端。

## 项目结构

```text
web/
├── src/
│   ├── routes/          页面路由与数据加载入口
│   ├── widgets/         页面级组合
│   ├── features/        业务功能
│   ├── entities/        跨 feature 的业务模型、查询与 UI
│   ├── shared/          站点级 API、工具与基础能力
│   ├── styles/          站点主题与方言
│   ├── test/            测试装配
│   ├── router.tsx       路由器与 SSR 查询缓存
│   └── styles.css       全局样式入口
├── packages/            可独立交付的 workspace 包
├── e2e/                 浏览器契约与测试 API
├── scripts/             路由回归、资源同步等脚本
├── public/              静态资源
├── vite.config.ts       Start、构建与开发代理
└── server.mjs           生产 SSR 入口
```

## 相关文档

- [项目总览](../README.md)
- [后端接口与开发](../api/README.md)
- [前端代码规范](../docs/guides/frontend-style-guide.md)
- [页面转场指南](../docs/guides/view-transitions.md)
- [贡献指南](../CONTRIBUTING.md)
