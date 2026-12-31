# Violet

[![CI](https://github.com/VOD-Studio/violet/actions/workflows/ci.yml/badge.svg)](https://github.com/VOD-Studio/violet/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/VOD-Studio/violet)](https://github.com/VOD-Studio/violet/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

面向个人创作者的开源博客平台：长文、笔记、图集各有其位，读者可以批注、聊天，AI agent 可经 MCP 参与写作。

[在线体验](https://xunrua.top) · [快速开始](#快速开始) · [生产部署](#生产部署) · [文档索引](docs/README.md)

![Violet 首页、博客列表与文章阅读效果图](docs/images/violet-preview.webp)

## 功能

### 内容

- 首页：整页是一片湖，精选文章的封面立在水边，点小的换到前面；往下是最近的文章和推文、在写的系列、图集，页脚的气泡是旧文章。顶栏可直接搜文章、推文和图集
- 文章与系列：TipTap 编辑器，公式、流程图、代码高亮、链接预览、X 推文嵌入，版本管理与发布状态机；后台默认每页 50 篇，支持分组拖拽持久排序、置顶、公开浏览、非公开预览与分页浏览记录
- 文章排期：草稿可定时发布、改期、取消或立即发布。后台概览按周和日期查看待发文章，侧栏显示本周待发篇数。
- 后台概览：按日查看浏览、评论和公开发布，对照文章流量分布；从待办进入审核队列，查看 API 延迟，并在基础设置开启或清除浏览里程碑。
- Markdown 导入：有文章创建权限即可在「新建文章」多选文稿或文件夹生成草稿，无需列表查看权限；也可从文章列表导入。支持标题、slug、标签、系列、封面与转载原文地址，逐篇报告图片处理结果和未导入原因。
- 手记：按发布日期浏览已发布的手写记录，可按类型、项目和标签筛选；后台在清单上方快记，按类型计数筛选，仓库进展单列为只读汇总
- 图集：工作稿与公开版本分离，支持更新发布、撤回与稳定地址分享
- 项目总览：按维护状态筛选项目，展示真实发布或路线图进度，直达详情与已配置的文档
- 关于页：站长资料、项目进展与基于公开仓库提交和版本的花园生长史
- 项目路线图：条目分三阶段，支持阻塞/修复/扩展关系；公开画布页，文章可嵌入随项目实时更新的路线图块
- 可运行代码块：Python / Node / Go / Rust / Bun 沙箱执行，支持本页内 Vim 编辑、文件名与作者标行，流式结果回到正文

### 外观

- 主题：明暗跟随系统；四季预设默认随季节切换，也可输入种子色生成自定义主题，任何颜色都调到满足对比度门槛，首帧即生效
- 装饰：季节可跟随主题或独立选择；插画、飘落与挂件分别启停，不改变正文布局

### 社区

- 批注评论：段落与选区批注、GIF 表情和图片、审核工作流；文章与推文评论共用多表情回应与最新/热门排序
- 推文与主页：最新／热门／有图时间线、作者与话题发现、X 原文快照、分享至多个会话或导出为图片；后台推文清单按来源分组，外站转发分清本站转发者与原作者；个人主页支持封面
- 聊天：私聊与私有房间、成员禁言（定时／永久与原因）及房间管理员、全员禁言、慢速模式、进房审核、移出与黑名单、举报和管理记录、乐观发送与失败重试、撤回、转发、收藏、消息与会话置顶、全部历史搜索、投票、表情反应、@提及、输入 `/` 提示机器人命令（含其他站点）、已读回执、成员在线状态（可隐身）、语音消息、视频消息（发送前在浏览器里压缩，看的时候可换清晰度或按网速自动选）、文件消息、歌曲分享卡、B 站视频点播与相关推荐、GitHub／X／知乎／网页链接卡片与右键复制、SSE 实时事件、Web Push
- 聊天联邦：可选接入 Kizuna，支持跨站群聊、私聊、成员禁言与角色同步、来源站点自定义身份徽标、图片、语音、文件、贴纸、拍一拍、投票、机器人权限申请卡片、输入提示和按需共享在线状态，可在后台 → 聊天 → 跨站管理互通的站点
- 通知中心：互动提醒实时推送，浏览器与站内同步未读
- 表情选择：评论、推文与聊天共用，所有分组连成一条长列表，支持搜索、全部分组总览、键盘浏览、连续插入与本机最近记录；自定义表情可上传收藏，管理员可统一下架违规内容
- 幸运抽签：独立无导航抽签页（`/draw`），支持可控人数随机抽选、互抽配对与轮流翻牌，提供极简和 3D 拆卡包两种视觉风格，规则与卡面素材可在后台（`/admin/draw`）配置

### AI 与程序接入

- MCP：按权限分域的六个 server（公开读取 / 评论 / 文章读写 / 抓取订阅 / 笔记 / 路线图），见 [MCP 使用指南](docs/guides/mcp-servers.md)
- REST API 与 OpenAPI 文档，个人访问令牌自主管理
- 自动账号：灵伴 Mofu 以自己的账号参与聊天；后台 → 聊天 → 灵伴可改名称、头像与简介，房主可在会话内禁言角色
- OMP 用量：原生插件安装、私有上报与个人看板，展示模型、Token 和 API 等价成本；[接入指南](docs/guides/omp-usage.md)

### 站点管理

- RBAC 权限：内置与委派超管、细粒度角色授权；后台「成员与权限」用页签切换用户清单与角色授权，角色在表内勾选授权，权限定义单独维护
- 邀请注册：可设为仅限邀请注册；邀请链接带角色、次数与有效期，邮箱验证或第三方首次登录时才计一次使用，可随时撤销
- 后台导航：桌面按权限展开五个分区，写文章时给正文让出空间；窄屏从顶部进入同一批栏目，待审和定时发布数来自实际记录。
- 操作审计：事件驱动 append-only 日志
- 系统：侧栏只占一个入口，页内分概览、数据库、维护、操作日志四个页签；概览看运行读数与依赖服务状态（分清不可达与未采集），维护里按权限开放受控 SQL 控制台、流式导出、定时备份与恢复，操作日志可筛选并查看详情
- 站点设置：侧栏只留一个入口，页内分站点（站点信息、内容与评论、关于页）、账号与接入（登录与注册、GitHub 同步、AI 模型、站长此刻、MCP 接入）、运行参数（图片与上传、代码运行、请求限流）三组十一类，一类一页；凭据只显示是否已配置，不回显原值
- 运行策略：限流、日配额、图片编码、上传队列与沙箱资源，版本化保存
- 素材库：按类型筛选并显示各类数量，可只看经引用核对确认未被使用的素材（核对未完成时不给结论），网格与表格均可批量选择
- 公告：支持生效区间与可选链接，链接可指向站内路径或 http/https 地址
- 站点音乐：连接网易云维护展示歌单，公开页经 Kite 播放器播放
- 实时状态：接收 Nowbeam 上报，顶栏展示站长正在播放的音乐与正在使用的应用
- 智能助手：可选接入 [MofuBot](https://github.com/VOD-Studio/MofuBot)，访客可在任意页面提问站内公开内容，登录用户还能让它用自己的权限操作网站，敏感操作先确认

## 技术栈

| 部分 | 选型 |
| --- | --- |
| 前端 | React 19、TypeScript、TanStack Start（SSR）、Vite 8、Tailwind CSS v4、`@violet/ui`、TipTap |
| 状态 | TanStack Query v5、Zustand |
| 后端 | Go 1.26、Chi、GORM、golang-migrate |
| 数据 | PostgreSQL 16、Redis 7 |
| 工程工具 | pnpm、Biome、Docker Compose、GitHub Actions、release-please |

后端采用 DDD 四层（domain / application / infrastructure / interfaces）与手工依赖装配，前端按 Feature-Sliced Design 组织。详细说明见 [api/README.md](api/README.md) 与 [web/README.md](web/README.md)。

## 快速开始

### 环境要求

- Go 1.26.10+
- Node.js 20+ 与 **pnpm**（前端包管理器，禁止 npm/yarn）
- Docker & Docker Compose

### 初始化

```bash
# 1. 复制环境变量模板（务必修改 DATABASE_PASSWORD 等敏感配置）
make env

# 2. 一键初始化（启动数据库、运行迁移）
make setup

# 3. 启动开发环境（前后端并行）
make dev
```

启动后：

- 前端：http://localhost:5173
- 后端 API：http://localhost:9090
- 健康检查：http://localhost:9090/api/health

后端用容器、前端在本机运行时，使用 `make dev-mixed`。Vite 从 `127.0.0.1:5173` 开始，遇到占用就试下一个端口；打开终端 `Local:` 打印的地址。这个命令也持续同步 API 源码，Go 改动由 Air 重编译；Ctrl+C 停止两端的监听，保留后端容器。

不想在本机装 Go 和 Node.js 时，可用全容器化开发环境，Go、Node.js、PostgreSQL、Redis 都跑在容器里：

```bash
make docker-dev
```

日志与停止分别用 `make docker-dev-logs`、`make docker-dev-down`。在 coder / code-server 等容器内开发时，数据库需经 `host.docker.internal` 访问，步骤见 `make dev-dind` 说明或 [Makefile](Makefile)。

## 生产部署

仓库提供 [Docker Compose 生产配置](deploy/compose/docker-compose.prod.yml)，但它沿用了当前线上实例的部署环境，不能不改配置就当作通用的一键安装包：

- 配置自己的域名、CORS 来源与 HTTPS 反向代理；当前编排依赖外部 `nginx-proxy` 网络。
- 核对数据库密码、`RESOURCE_SIGNING_KEY` 与管理员配置，敏感值放在根 `.env`，不提交到仓库。
- 按服务器环境调整外呼代理地址和 Docker / Podman socket 挂载。

`make deploy-prod-init` 初始化环境文件；完成上述配置后，`make deploy-prod` 构建镜像、执行迁移并启动服务。线上拓扑、发布与回滚见[发布手册](docs/deploy/release-runbook.md)，服务器配置与手动发布见[部署手册](docs/deploy/manual-deploy.md)。

可选服务需要单独准备：

- [可运行代码块](docs/deploy/manual-deploy.md#代码运行器可运行代码块沙箱执行)：需要容器运行时与对应语言的 runner 镜像。
- [站点音乐](docs/deploy/manual-deploy.md#kite-音乐服务可选)：需要 Kite 服务及凭据配置；播放范围受账号权益和上游接口限制。
- [实时状态](docs/guides/nowbeam.md)：需要在 Mac 上运行 Nowbeam，反向代理为上报端点转发 WebSocket。
- [智能助手](docs/deploy/release-runbook.md#mofubot-智能助手)：MofuBot 随站点部署并自动配置密钥；需要一个大模型服务，可以沿用站点的 LLM 设置。

## 常用命令

```bash
make help           # 查看所有可用命令

# 开发
make dev            # 启动完整开发环境（api + web + postgres + redis）
make docker-dev     # 全容器化开发环境
make up             # 仅启动 PostgreSQL + Redis
make logs           # 查看日志

# 数据库
make migrate            # 执行迁移
make migrate-down n=1   # 回滚一次迁移
make db-shell           # 进入 psql

# 代码检查与测试
make api-lint       # 后端 golangci-lint
make api-test       # 后端测试
make web-lint       # 前端 biome
make web-typecheck  # TypeScript 类型检查
make web-test       # 前端 Vitest

# 构建
make build          # 构建前后端生产版本
```

## 项目结构

```text
violet/
├── api/                    Go 后端服务（DDD 四层）
│   ├── cmd/                server / migrate / export-openapi 等 CLI 入口
│   ├── internal/
│   │   ├── domain/         领域层（聚合根、值对象、仓储端口、领域事件）
│   │   ├── application/    应用层（用例编排、CQRS command/query）
│   │   ├── infrastructure/ 基础设施层（GORM 实现、Redis、外部 API 适配）
│   │   ├── interfaces/     接口层（HTTP handler、路由）
│   │   ├── app/            依赖注入容器（手工装配，每模块一个 *_container.go）
│   │   └── middleware/     HTTP 中间件（session/CSRF/限流/审计）
│   ├── migrations/         数据库迁移（golang-migrate）
│   ├── pkg/ompusage/        可独立分发的用量 SQL / JSON 契约（Go / Rust 同源消费）
│   └── config.yaml         入库配置（全量配置文档，敏感值走根 .env）
├── web/                    React 前端应用（TanStack Start SSR）
│   ├── packages/           可独立使用的组件包（ui / react-tweet / kanban / inkline / theme）
│   ├── src/
│   │   ├── routes/         文件路由
│   │   ├── features/       业务模块（feature-sliced）
│   │   ├── entities/       跨模块领域实体
│   │   ├── widgets/        页面级组合组件
│   │   └── shared/         站点级通用能力
│   └── server.mjs          SSR 生产服务器
├── deploy/                 部署资产（生产 Compose 编排、Nginx vhost、CI Runner）
├── docs/                   项目文档（索引见 docs/README.md）
├── scripts/                工具脚本（本地开发启动、Git 钩子、部署、冒烟测试）
├── tools/omp-violet-usage/  独立 OMP 用量采集扩展
└── docker-compose.yml      开发基础服务编排
```

## Git 工作流

启用代码检查钩子（首次 clone 后运行）：

```bash
./scripts/install-hooks.sh
```

提交规范（Conventional Commits，中文 subject）与分支命名详见[贡献指南](CONTRIBUTING.md)。

## 独立组件

- [@violet/ui](web/packages/ui/README.md)：React 组件、语义主题与 CSS。
- [@violetjs/react-tweet](web/packages/react-tweet/README.zh-CN.md)：原生 X 推文展示与服务端数据获取。
- [@violetjs/kanban](web/packages/kanban/README.zh-CN.md)：受控看板、画布与关系图。
- [@violetjs/inkline](web/packages/inkline/README.zh-CN.md)：手绘矢量图、SVG / Canvas 渲染与绘制动画。
- [@violetjs/theme](web/packages/theme/README.zh-CN.md)：由种子色生成通过 WCAG 与 APCA 门槛的明暗色阶。

## 文档

- [文档索引](docs/README.md)：开发指南、部署手册与架构决策。
- [MCP 使用指南](docs/guides/mcp-servers.md)：服务能力、授权边界与客户端配置。
- [编辑器手册](web/src/features/editor/docs/README.md)：写作工具与内容块用法。
- [架构决策记录](docs/adr/)
- [安全政策](SECURITY.md)：安全问题的报告方式。

## License

[MIT](LICENSE)
