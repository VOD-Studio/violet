# 发布与回滚手册

## 日常发布

1. 功能与修复 PR 合入 `release/2.0`，release-please 根据 Conventional Commits 更新一个 release PR。普通 PR 用 merge commit，release PR 用 squash merge。
2. 主干每次 push 先运行完整 `CI`，包括全部后端/前端单测与双侧镜像构建；仅修改 `CHANGELOG.md` 与 `.release-please-manifest.json` 且递增版本的 `release-please` 发版提交走快速路径，跳过重复单测只构建镜像，由 `Release evidence` 通过 GitHub API 核验其父提交已完成全量主干 CI。`Release evidence` 只有在 `CI Gate` 和镜像任务成功后才能上传验收清单；清单绑定同一 SHA、当前 attempt 和镜像 digest。
3. `Deploy` 监听主干 CI 成功事件，核对真实运行、全部必需任务和当次清单。manifest 中的版本尚未发布时，在 `release-state` 锁内登记候选，创建 tag、GitHub Release 和 `release-manifest.json` 附件，然后部署原 digest。Deploy 不再重复运行测试或构建镜像。
4. 在 Actions 的 Deploy summary 查看实际部署版本、提交、双侧镜像和 schema。GitHub Release 表示候选已完成验收，**不表示生产部署成功**。

`release-please-config.json` 的 `exclude-paths` 是目录过滤，不支持单个文件或 glob。仅修改 `.github/`、`scripts/`、`docs/` 或 `web/e2e/` 的提交不单独触发应用版本；混合应用源码的提交仍参与版本计算。纯 CI、运维或文档 PR 使用 `chore`、`ci`、`test`、`docs` 等类型，包括同时修改 README 或发布配置的情况。不要靠手动关闭 release PR 或修改已有 tag 纠正提交分类。

```mermaid
flowchart LR
    A[主干 push 或手动 CI] --> L[lint 与类型检查]
    A --> T[完整测试]
    A --> B[生产构建与双侧镜像]
    L --> G[CI Gate]
    T --> G
    B --> G
    G --> E[验收清单]
    E --> C[CI 整体成功]
    C --> V[Deploy 核对证据并发布]
    V --> D[部署原镜像 digest]
    D --> M[独立 SQL 迁移]
    M --> S[资源准备与容器切换]
    S --> H[公网健康与资源检查]
    H --> F[成功归档或恢复旧发布]
```

候选登记、正式发布与 release PR 维护共用 `release-state` 锁；检查和构建不占锁。生产事务另用 `deploy-production` 锁，服务器保留文件锁。两个 Actions 并发组均使用 `queue: max`，最多保留 100 个等待任务；入队次序不代表提交先后。运行被取消或队列满时，候选仍可从 `release-candidate` 及 manifest 恢复，不能把 Actions 队列当作唯一记录。

同版本尚未发布时，后续完整 CI 成功的后代 SHA 可以推进候选，修复失败候选不需要升版本。晚完成的旧运行不能覆盖新候选；已发布版本的后续 CI 只做验证，不重新发布或部署。release-please 在当前版本公开发布且清单完整前暂停下一张 release PR，发布后主动触发维护。进入生产锁后仍检查祖先关系，已被线上双侧版本包含的旧发布不会覆盖生产。不要手工移动或删除候选分支。

lint、类型检查、构建和测试拆为独立任务并行执行。API 的构建、golangci-lint、数据库测试与镜像构建互不等待；仅数据库测试启动 PostgreSQL。Web 的 lint、类型检查、生产构建、站点单测和独立包验收并行。`Backend (Go)`、`Frontend (React)` 和 `CI Gate` 核对实际结果；发布另行要求主干 CI 的每个必需任务成功（或经核验的纯发版提交复用其父提交的完整主干 CI），skipped 不充当通过。

CI 包含 PostgreSQL 仓储与迁移集成测试、前端构建与 Vitest 单测、独立包消费验收，以及工作流、部署脚本和 Compose 校验。Playwright 全站浏览器契约拆分为独立的非阻塞工作流 `.github/workflows/web-contracts.yml`（每日 04:15 自动巡检与随时手动触发，CI 开启 `retries: 1`），不阻塞 PR 合并与生产部署。镜像用提交标签保存，实际部署只使用构建产出的 `ghcr.io/...@sha256:...`，不读取或改写 `latest`。

`SELF_HOSTED_RUNNER` 同时控制 CI、release PR 维护、候选准备、发布、部署告警和 API 文档同步。关闭时在 GitHub 托管机运行；开启前先完成 [Omarchy 强制验收](runner-setup.md#完整-ci-验收与启用)。开关只选工作流的运行器，不选生产目标：数据库迁移、容器切换和回滚始终由 `rua` 上已有的 Actions runner 执行。

### PR 影响范围与耗时分片

PR 对照目标分支的 merge base 生成选测计划，不根据提交标题跳过检查。Go 使用 `go list` 的生产、测试和 integration 依赖图选择变更包及其反向依赖；Vitest 使用实际模块依赖图；浏览器契约使用显式影响映射。删除、重命名、共享配置、生成输入或无法证明影响范围的变更保守全量。选测计划保存理由与文件清单，Web summary 同时显示选择数量和理由；计划中的测试失败、漏跑或意外跳过都会阻断门禁。

仅介绍文档的 PR 不启动应用重任务。顶层 `api/README.md`、`web/README.md`、根 README、根文档配图与 `.agents/**` 不作为应用输入；被站点导入的 Markdown、包内 README 和示例仍参与选测。主干非发版 push、手动 CI 和 Runner acceptance 始终全量，不受文档排除影响。

站点单测最多 2 个分片，浏览器契约（在独立工作流 `web-contracts.yml` 中运行）最多 2 个分片。按历史成功测试耗时的中位数降序分配，每次放入预计剩余工作最少的分片；无历史的文件仍会执行，使用保守默认值。PR 只读取主干缓存，只有完整主干验收成功的测试报告可更新耗时历史；失败、超时和重试样本不参与估算。

PR 的 Web 镜像任务只在 Docker 输入或依赖清单变化时运行；源码始终由独立的生产构建任务验证。主干 CI 构建并推送双侧 SHA 镜像，发布直接消费其 digest，不再构建第二份镜像。Runner acceptance 构建镜像但不发布。

工作流语法检查使用 [actionlint 并发队列补丁](https://github.com/rhysd/actionlint/pull/654)的固定提交 `644076a59742c2d1540ebd4686eab3c308f0e562`，源码归档在构建前校验 SHA-256。上游正式版 1.7.12 尚不识别 GitHub 已支持的 `queue`，本地使用该旧版会误报；检查器安装步骤见 `ci.yml`。未屏蔽语法错误，非法队列值及 `queue: max` 与取消运行的冲突仍会失败。

独立包仍保留自己的验收边界：站点单测不重复执行 `ui`、`react-tweet`、`kanban`、`theme` 的测试；`inkline`、`agent-status`、`mascot` 沿用站点配置。独立包的类型检查、浏览器行为和真实 tarball 消费继续执行，PR 仅选择受影响的包。

三个 required check 为 `Backend (Go)`、`Frontend (React)` 与 `CI Gate`。未选中的应用任务以 skipped 结束；被选中的任务必须 success。检测结果缺失、runner 选择失败、必要任务失败或取消都会使 `CI Gate` 失败，不能把前置失败造成的跳过当成无变更。

本地验证最终门禁的退出码与失败传播：

```bash
node --test web/scripts/ci-tests.test.mjs
python3 -m unittest discover -s scripts/tests -p 'test_ci_*.py' -v
python3 -m unittest discover -s scripts/tests -p 'test_web_results.py' -v
```

### 多个 PR 与补丁版本

release-please 为每个发版批次递增一次补丁号，例如 `2.34.0` 到 `2.34.1`。新增功能仍归入更新日志的「新增」章节。需要指定次版本、主版本或其他目标版本时，在发布批次确定后为整批设置一次 `Release-As`。

PR 检查拒绝小于或等于目标分支 manifest 的版本意图；release-please 执行前再次检查最新主干整个未发布批次。若 release PR 先合并、旧 PR 后合并，过期 footer 会让发布流程明确失败，不能静默重用旧版本。修复时移除或更新尚未合并分支中的过期 footer；若已进入主干，需维护者处理该批次历史，普通追加一个新 footer 不会抵消旧 footer。

这不是合并队列。若分支规则允许使用旧的绿色检查，PR 仍可能合入，然后被发布前检查拦住。启用“合并前分支必须更新”可把失败提前到合并前。

### 大版本预发布

3.0 在长期分支 `release/3.0` 上开发，期间 `release/2.0` 照常发布 `2.34.x`，线上不受影响。

1. 3.0 的 PR 以 `release/3.0` 为目标，PR 检查与 `release/2.0` 相同，用 merge commit 合入。
2. 每次合入后，`Beta` 工作流跑完整 CI，通过后创建 tag 和 GitHub 预发布 `v3.0.0-beta.N`。它不推送镜像、不部署，也不修改 `CHANGELOG.md` 和 `.release-please-manifest.json`；站点更新日志不显示预发布。CI 失败时没有新 beta，修好后随下一次合入产生。
3. `release/2.0` 发版后及时把它合进 `release/3.0`，尽早处理冲突：

   ```bash
   git fetch origin release/2.0 release/3.0
   git switch -c chore/sync-release-2 origin/release/3.0
   git merge origin/release/2.0
   ```

4. 全部完成后，开一个从 `release/3.0` 到 `release/2.0` 的 PR。合并提交的正文末尾写 `Release-As: 3.0.0`，release-please 随后创建 3.0.0 的 release PR；合并它才会正式发布和部署。3.0.0 发布后不再产生 beta。

生产只从 `release/2.0` 部署，因此 3.0 的数据库迁移在合回之前不会在线上执行。两条分支都新增迁移时，同步后要核对迁移编号没有重复，并让 3.0 的编号排在线上已执行的之后。

## 生产事务与归档

公开入口由 `nginx-proxy` 提供 TLS，`/api/` 和 `/uploads/` 经 `upstream violet_api`（`keepalive 64`）转发至 API，其余页面经 `upstream violet_web`（`keepalive 64`）由 Web SSR 服务。带 hash 的静态资源构建期同步生成 `.gz` 旁路文件，由 nginx 开启 `gzip_static on;` 从共享目录零 CPU 直出，其中包括本地自托管的 Noto Serif SC Variable、Maple Mono、Alex Brush 与流程图字体分片（按 `unicode-range` 按需下载并保持一年 `immutable` 缓存）。PostgreSQL、Redis、上传和备份使用独立卷。

首页 `/`、博客列表 `/blog`、文章页 `/blog/{slug}` 及关于/友链/更新日志/项目/笔记/图集/系列等公开页的匿名 GET（无查询参数、无会话及鉴权头）在 Web SSR 进程内缓存完整 HTML 并一次性预压缩 `br` 与 `gzip`（容量上限 32 MiB），按路径与外观/主题/装饰 cookie 区分：20 秒内命中，未命中或过期刷新期间合并同键并发渲染请求，过期重渲染失败时旧版最多再兜底 120 秒。对于默认无偏好匿名游客，`violet-web` 附加 `X-Accel-Expires` 供 `nginx-proxy`（`deploy/nginx/01-violet-cache.conf` + `deploy/nginx/xunrua.top`）直接以预压缩字节流做短时微缓存并开启 `proxy_cache_background_update`；浏览器侧仍保持 `Cache-Control: private, no-store`。

公开无鉴权只读 API（`/api/v1/posts`、`/api/v1/posts/{slug}`、`/api/v1/publications`、`/api/v1/settings`、`/api/v1/site-identity`、`/api/v1/tags` 等）由 API 进程内 `PublicResponseCache` 提供 singleflight 预压缩 `gzip` 与 `ETag/304` 缓存（内容变更写操作成功后即时失效），并对匿名只读 GET 叠加 `nginx-proxy` 短时微缓存；携带登录会话或 `Authorization` 的请求一律绕过前置微缓存。验收可连续请求 `https://<域名>/` 或 `https://<域名>/api/v1/posts`，对照 `x-edge-cache: HIT`、`x-ssr-cache: hit`、`x-api-cache: hit` 与 `content-encoding: br/gzip`；再带登录 cookie 请求，应返回 `x-edge-cache: BYPASS` 且无 `x-ssr-cache`。

音乐是可选后端模块。默认 Compose 自建空 `violet_music` 网络；同机接入 Kite 时由 `.env` 显式指定 `KITE_NETWORK_NAME=kite_network`、`KITE_NETWORK_EXTERNAL=true`，发布前确认该外部网络已存在。只有 API 加入 Kite 专网，服务令牌与 Cookie 加密密钥仅留在后端部署环境。前置配置及验收见 [Kite 音乐服务](manual-deploy.md#kite-音乐服务可选)。

简历服务端 PDF 导出由独立内网容器 `resume-renderer`（镜像由 `api/Dockerfile.renderer` 构建，Go + `chromedp` + Alpine Chromium，决策见 [ADR-0031](../adr/0031-resume-pdf-go-renderer.md)）承担。该容器只接入 `internal: true` 的 `violet_resume_renderer` 网络，无外网出口，仅允许访问 `http://web:3000/internal/resume-print`。生产通过 `.env` 配置 `RESUME_PDF_RENDERER_TOKEN` 鉴权；若 `RESUME_PDF_RENDERER_URL` 留空，后端返回 `PDF_RENDERER_UNAVAILABLE`，前台保留浏览器打印降级路径。

首次接入要求现有 API/Web 容器与 Compose 配置齐全、数据库迁移记录 clean。脚本先捕获实际镜像 ID 和配置，保存为 `bootstrap-*` 归档，再部署候选。它不是空服务器安装器。后续版本以 `/root/docker/violet/.releases/` 为准：

| 文件 | 运维用途 |
|---|---|
| `current.json` | 已验证的实际镜像组合、提交与数据库版本 |
| `versions/<版本>/` | 成功发布的清单、Compose 与 nginx 配置快照 |
| `schema.json` 与 `migrations/` | 当前 schema 及旧镜像恢复所需的迁移文件束 |
| `pending.json` 与 `transactions/` | 未完成事务与恢复依据 |
| `paused.json` | 用户主动回滚后暂停正向部署，显式成功恢复才删除 |

旧 `.current-version-api/web` 只用于首次导入，不再写入。归档版本绑定唯一镜像组合，不允许把同一个版本改成另一组镜像。默认部署 `both`；手动单侧发布会保留另一侧镜像及来源提交，但依然归档整套组合。**不能先用同一版本部署 API，再用它补部署 Web**；补齐时使用新提交或新版本。来源不明或交叉的单侧版本会被拒绝，改用更新的双侧发布。

切换前先拉取固定 digest、执行独立 `/migrate up`、准备静态资源。静态文件逐个原子替换，保留旧 hash 文件，避免打开中的页面丢失旧资源。切换后校验实际容器镜像、公网 API 健康、文章分页响应、SSR HTML 和同源 JS/CSS。

后台系统卡的部署时间来自生产事务切换 API 镜像时写入的 `current.json.api_deployed_at`，同一值由 Compose 覆盖配置通过 `API_DEPLOYED_AT` 注入 API。仅发布 Web、重试同一镜像或重启容器不刷新；主动回滚切换到另一 API 镜像时记录本次切换时间，失败事务自动恢复上一份已验证的记录。未记录过的旧部署不显示时间，不以 tag、构建或启动时间代替。

公网验收使用独立直连，不继承镜像拉取配置的 `HTTP_PROXY` / `HTTPS_PROXY`，HTTPS 证书仍按默认信任链校验。脚本不修改进程代理环境，镜像拉取继续使用原有代理。排查验收连接错误时检查服务器到站点的直连路径，不能仅以镜像代理可用判断站点可达。

生产 API 启动只检查 schema，不执行 SQL 迁移或 GORM AutoMigrate。迁移成功后发生资源准备、切换或健康检查失败，会恢复上一份双侧镜像与配置，并重新验证；此次部署仍报告失败。数据库不自动降级。旧 API 恢复时只读挂载与当前 schema 对应的迁移文件束，避免旧启动器因缺少新迁移文件无法启动；**这不保证旧业务代码兼容破坏性 schema 变化**，迁移必须保留回滚窗口内的读写兼容性。

API 镜像内置固定 `cwebp 1.6.0`，构建阶段实际执行 PNG→WebP 探针；Go 服务仍以 `CGO_ENABLED=0` 构建，编码器为独立静态程序。启动与策略发布再次验证工具版本和编码能力，依赖缺失会明确失败，不以错误工具返回的“成功版本号”替代能力检查。

开发与生产 API 均以 UID/GID `65532` 运行。开发 Compose 的 `api-volume-init` 仅在启动前准备编译缓存和备份卷属主；API 不以 root 运行。首次升级时执行 `docker compose -f docker-compose.dev.yml up --build -d`，由该一次性服务处理旧 root 卷；不要手工对整个开发目录递归 `chmod`。


## Kizuna 聊天联邦

在 GitHub 仓库变量中设置 `KIZUNA_DOMAIN` 为本站已接入 TLS 的域名，例如 `xunrua.top`。下一次包含 API 的发布会启动固定摘要的 Kizuna 边车。留空时发布关闭联邦入口，已有的边车数据卷会保留。联邦地址包含该域名，初始化以后应继续使用原域名。

部署事务首次生成适配接口共享密钥，保存到服务器 `.releases/kizuna/adapter-secret`。签名密钥、SQLite 数据库与快照保存在 `violet_kizuna_data` 卷内。后续发布复用这些文件，备份时一并保留。适配器与边车 Local API 只在 Compose 后端网络上监听。

每次发布会把缺少的媒体类型和上限补进 `.releases/kizuna/config.json`，并将文件摘要写成边车容器的 `violet.kizuna.config-sha256` 标签。摘要变化时 Compose 重建边车，配置随之生效。手工修改该文件后，执行 `docker restart violet-kizuna` 立即生效。

边车会记住对方站点支持的能力，最多 1 小时。对方刚升级时，新能力（例如提示对方机器人的命令）最晚一小时后出现；想立刻生效就执行 `docker restart violet-kizuna`。

nginx 仅将 `/.well-known/kizuna` 与 `/_kizuna/` 转发到边车。发布检查边车就绪探针和公开发现响应。恢复或回滚时按归档启动或停止边车。

发布完成后，在 **后台 → 聊天联邦** 填写对端的联邦域名和服务地址。对端也需要把本站加入白名单。双方启用后，在聊天房间详情开启联邦并按联邦地址邀请用户。

聊天列表的「我的联邦地址」可查看、复制地址和管理隐私。助手的邀请地址在 **后台 → 设置 → 智能助手**。对方房主邀请后，助手会像群成员一样参与聊天。

图片、独立贴纸和文字中的图片表情由边车传输，单个文件上限为 10 MiB。支持图片的对端可拉取发件站点存储的表情，内置 Unicode 表情以字符发送。群成员可在房间详情拍一拍，群持有站点的成员可发起投票。投票结果由持有站点确认后同步。

### Violet 持有群的跨站机器人功能

先备份双方边车数据卷并升级双方站点适配器与 Kizuna，再升级 MofuBot。Violet 迁移 `210` 保存暂停状态。两端边车须支持 `builtins`、`approval`、`delegation` 和交还授权；旧边车可能仍开放其内置功能。授权不会自动增加委托；功能版本变化后须重新申请。

含 API 的发布可通过仓库变量 `KIZUNA_IMAGE` 指定正式发布的 `ghcr.io/vod-studio/kizuna@sha256:` 加 64 位小写十六进制摘要；不能使用 `latest` 或版本标签。留空使用 Compose 固定版本，启用上述策略前请确认它支持新协议。仅发 Web 沿用当前摘要，回滚用目标版本归档的摘要。部署会核对实际运行的镜像。

以下持有方设置写在服务器的 `.env` 中，重建 API 容器后生效。

| 环境变量 | 默认开放 | 如何关闭 |
| --- | --- | --- |
| `KIZUNA_BOT_BUILTINS` | `member.kick,member.mute,message.redact` | `[]` 关闭全部标准功能 |
| `KIZUNA_BOT_APPROVAL` | `member.mute,message.redact` | `[]` 不允许非群管请求单次审批 |
| `KIZUNA_BOT_DELEGATION` | `member.mute,message.redact` | `[]` 不允许委托机器人来源站的管理员 |
| `KIZUNA_BOT_ROOM_NOTIFICATIONS` | `true`：允许仍在群里的本站真人用本人账号确认，静音或恢复自己的群通知 | `false` 关闭此功能 |

前三项接受逗号分隔的名称。Violet 不开放 `room.update` 和 `room.pins`。审批和委托只适用于已列在 `KIZUNA_BOT_BUILTINS` 的标准功能，不代表机器人已授权；委托还须持有方在批准授权时明确同意。自定义通知功能不接受这两种特例，也不会禁言群成员。

## MofuBot 智能助手

[MofuBot](https://github.com/VOD-Studio/MofuBot) 随站点首次部署一同拉起主容器 `violet-mofubot` 与同网桥内的独立容器更新器 `violet-mofubot-updater`，不需要准备额外的 GitHub Token 或 Secret。

- **日常升级（推荐）**：启用后，MofuBot 自己通过 GitHub Releases 检查新版本并汇总跨版本升级提醒。在 MofuBot 后台「系统 → 维护」里即可选择更高版本并一键前向升级，由 `violet-mofubot-updater` 经宿主机容器 socket 原地平滑重建 `violet-mofubot`（升级前自动在数据卷 `backups/` 目录保留数据库快照；nginx 通过变量动态解析容器地址，换 IP 后无需手动重载）。
- **站点发布不覆盖已更新版本**：一旦 `violet-mofubot-updater` 接管且主容器处于运行状态，后续 Violet 正常发版（未显式设置 `vars.MOFUBOT_IMAGE` 时）不再覆盖或重启 `violet-mofubot`，只同步刷新 `violet-mofubot-updater` 自身，避免双头管理。
- **国内机代理前提**：`violet-mofubot-updater` 通过宿主机 `podman.socket` 拉取 `ghcr.io` 镜像，宿主机 `podman.service` 需配置本地代理（见 [Podman socket 与镜像拉取代理](manual-deploy.md#前置条件)）。

首次部署在服务器 `.releases/mofubot/` 生成四个密钥，后续部署继续使用：

| 文件 | 用途 |
| --- | --- |
| `site-key` | 站点与 MofuBot 之间的密钥 |
| `admin-token` | API 替管理员登录 MofuBot 后台时使用 |
| `secret-key` | 加密 MofuBot 保存的模型密钥；丢失后需要重新填写 |
| `updater-token` | MofuBot 调用同网桥 `violet-mofubot-updater` 的内部共享凭据 |

部署后打开 **后台 → 设置 → 智能助手**。站点的 LLM 设置已经填好时，首次连接会自动沿用，不需要操作，聊天会消耗这个模型的额度；在 MofuBot 后台删除或更换后不会再自动填上。要换模型、人设或外观，点“打开 MofuBot 后台”，会自动登录，需要系统管理权限。没有对话模型时它不会说话。

把它的账号（默认 `mofu`）邀请进群聊或选入频道后，它会像群友一样参与聊天。网页右下角的聊天窗口默认关闭，在 MofuBot 后台「网站 → 设置」里打开。聊天室双向文件收发需要配合 `0.2.25` 及以上的 MofuBot 镜像；跨站群收发文件时，两端 Kizuna 边车的 `media.allowed_mime` 须允许对应文件类型（部署脚本已默认补上 `application/octet-stream`），单文件转交与发出上限为 10 MB，落盘受站内聊天文件白名单约束。

接入 Kizuna 后，请对方将机器人邀请进对方持有的群。先升级支持分群查询和两阶段确认的 MofuBot，再升级本站 API。不用预先申请：有资格的人在群里 @ 它或回复它，缺权限时才发本群单项申请卡，卡上写明理由和几点前同意会接着办。原消息发出后 10 分钟内获准会接着办，超过时限需重新提出要求；需要本人确认的操作另发确认卡。若要让外站群主发起，请核对 MofuBot「渠道 → 网站 → 权限」里的「只听本站管理员的」。这里可以按群查看权限、撤回申请；提前申请全站权限是可选项。

若看到 `SENDER_NOT_MEMBER`，核实持有方的边车是否把该账号记为在群的机器人。普通成员身份或仅更新了影子用户资料都不等于机器人已入群。`PEER_NOT_ALLOWED` 则需检查两边互通设置。这两类错误都不代表站长已在卡片上拒绝。

在 MofuBot 后台「渠道」里接入 Telegram、QQ 等平台后，用户可以把那边的账号绑到本站：在平台上私聊它发送 `/bind`，按它给的链接打开本站的绑定页，核对账号后回去确认；也可以从本站「设置 → 账户与安全 → 聊天平台」开始。绑定页的地址用站点设置里的网址拼成，要填浏览器能访问的地址。

首次启动会从 kiriyuki.com 下载大肥鱼原版表情，进度在 MofuBot 后台「表情包」页的分组里查看。作者只允许署名后的非商业使用；站点转为商业用途时在同一处移除这个套组。

GitHub 仓库变量 `MOFUBOT_IMAGE` 可用于强制覆盖或停用：

| 取值 | 效果 |
| --- | --- |
| 不设置 | 首次部署按最新版本引导并启用 `mofubot-updater`；之后主容器由后台本机更新器管理，站点发版不覆盖 |
| `ghcr.io/vod-studio/mofubot@sha256:…` | 强制将主容器与更新器都固定到这个镜像摘要（写在它的 [Release](https://github.com/VOD-Studio/MofuBot/releases) 里） |
| `off` | 停用 MofuBot 与更新器，保留数据 |

改完变量后同样重新部署当前版本。

数据保存在 `violet_mofubot_data` 卷，与上述文件一起备份。nginx 把 `/mofubot/` 动态转发给它，站点接口 `/mofubot/v1/site` 不对公网开放；容器不接入数据库所在的网络。

MofuBot 的模型对话、语音识别/合成与在线表情下载经 `HTTPS_PROXY=http://host.containers.internal:20172` 外呼。首次创建 `violet_mofubot` 网络后，须在宿主机为其网桥网关启用 `socat-v2ray@<网关IP>.service`，否则后台会写“连不上服务器设置的代理”。写“连接对方服务器时被断开”时代理是通的，多半是 v2rayA 的境外节点不稳定；配置命令见 [服务器级代理组件](manual-deploy.md#服务器级代理组件api-与-mofubot-外呼)。

站点回滚不改变 MofuBot 的版本；回滚到不支持它的旧版本时停用。

MofuBot 启动时升级自己的数据库，旧版会拒绝打开升级过的数据库。部署失败自动恢复时，只要新版启动过就继续用新版；它仍不可用时只给出警告，站点照常恢复。不要手动换回旧镜像。

### 翻唱服务

[翻唱服务](https://github.com/VOD-Studio/MofuBot/blob/main/cover/README.md)把歌里的主唱换成人设的声音，让 MofuBot 唱原来的歌。它是单独的容器，默认不部署，因为要占用不少资源：

| 资源 | 用量 |
| --- | --- |
| 内存 | 制作时约 3.5 GB，限制在 5 GB；平时约 100 MB |
| 处理器 | 制作时用满空闲的核心，优先级低于其他服务 |
| 磁盘 | 镜像约 2.6 GB，模型文件约 2.6 GB |

服务器空闲内存有 5 GB 以上时，把仓库变量 `MOFUBOT_COVER` 设为 `on`，再重新部署当前版本：

```bash
gh variable set MOFUBOT_COVER --body on
```

```bash
gh workflow run deploy.yml --ref release/2.0 -f version=<当前版本> -f component=api
```

第一次启动后还要下载模型文件，进度见 `docker logs violet-mofubot-cover`。MofuBot 会自动把它加为模型来源“翻唱服务”，在后台“模型”页可以看到；删除后不会再加回来。

镜像拉取失败时只给出警告，沿用正在运行的版本，不影响站点发布。把变量改成其他值或删除，再重新部署就会停用；模型文件留在 `violet_mofubot_cover` 卷里，不需要备份。

## 回滚与手动部署

回滚仅接受服务器已归档的完整发布，恢复双侧镜像和配置；不构建、不拉远程镜像、不执行迁移。所需镜像必须仍在服务器缓存。

```bash
gh workflow run deploy.yml --ref release/2.0 -f version=v2.0.1 -f skip_build=true -f component=both
```

将 `v2.0.1` 换成 `versions/` 下的实际归档名，也可指定首次捕获的 `bootstrap-*`。旧流程留下的 tag 不等于可回滚归档。不要为腾空间清理归档引用的镜像或迁移文件束。

主动回滚在服务器写入 `paused.json`，阻止排队的正向部署。恢复时选择已验证版本并显式传 `resume=true`；只有部署与健康检查成功才解除暂停，恢复失败或过期候选不会解除。

```bash
gh workflow run deploy.yml --ref release/2.0 -f version=v2.0.2 -f resume=true
```

普通重试已有版本只需 `version`，复用该 Release 的镜像清单：

```bash
gh workflow run deploy.yml --ref release/2.0 -f version=v2.0.2
```

不填 `version` 和 `revision` 时继续已冻结候选。未发布候选的源码需要修复时，先合入修复并等待该 SHA 的完整主干 CI 成功；自动发布会选择同版本的后代 SHA。需要人工选择时，核对新增提交与 CHANGELOG 后执行：

```bash
git fetch origin release/2.0
gh workflow run deploy.yml --ref release/2.0 \
  -f version=v2.0.2 -f revision="$(git rev-parse origin/release/2.0)"
```

这只选择已有完整主干 CI 证据的 SHA；没有对应成功运行、当次清单或镜像 digest 就立即拒绝，不在 Deploy 中隐式补跑。已有正式 tag 的源码和镜像不可改写。完整 Release 的重新部署及服务器归档回滚不依赖临时 CI artifact，也不重跑验收；旧 Release 缺少清单时仍须明确版本并提供其原 SHA 的可信完整 CI 证据。

若历史 Release 已启用不可变保护，GitHub 不允许补传清单附件，此迁移会明确失败，不会绕过保护或移动 tag。此类旧版本仍可使用服务器已有归档回滚；不能把它视为已具备新流程的清单复用能力。

Runner 不可用时通过 SSH 调用同一个事务入口，详见 [手动部署指南](manual-deploy.md)。不要用重打 `latest`、直接 `compose up` 或清空静态目录替代归档恢复。

## 失败处理

- **CI 失败**：先修复失败场景；未获得完整成功证据的 SHA 不进入部署。需要重跑 CI 时重跑整次运行，不以旧 attempt 的成功任务拼接新证据。已移除部署构建自动重试，Deploy 不再承担应用验收或镜像构建。
- **网络准备失败**：checkout 设置低速中止和步骤超时；发布源码保留完整提交历史但按需下载文件，最多拉取五次，每次限时 120 秒，间隔逐次拉长；GHCR 登录最多尝试三次，每次限时 60 秒，失败后不会进入部署事务；每个镜像最多下载五次，间隔逐次拉长，全部在迁移和切换之前完成。这些重试不包含迁移、容器切换或整个 deploy job。先按 [Runner 出网检查](runner-setup.md#部署出网) 验证代理和结果上传链路，再决定是否人工重跑。
- **清单上传失败**：GitHub 上传接口要求明确的 UTF-8 字节长度；`gh api --input -` 不会自动为标准输入设置 `Content-Length`，发布脚本须显式提供。协议错误不要求创建新版本，也不能重打 tag；保留已通过的 CI、镜像 digest 与运行证据，修复上传后恢复同一版本。清单尚未完整前不维护下一版 release PR。
- **部署已恢复旧版本**：查看失败日志与 summary，确认 `current.json` 的实际版本。若源码和镜像未变，修复环境后按原版本清单重试；需要修改已发布源码时才创建修正版。自动故障恢复不等于用户主动回滚，不写入 `paused.json`。
- **nginx 找不到上游容器**：重建的容器可能要过一会儿才能解析，脚本会重试约半分钟，仍失败时在日志中给出 nginx 的 `[emerg]` 原因。对应容器反复重启也会这样，先看它的日志。
- **部署与恢复均失败**：错误摘要分别保留 `Deploy failed` 和 `restoration failed` 上下文；先区分首次失败与恢复失败的阶段，再检查 `pending.json`。摘要不输出子进程参数、标准输出或错误输出中的凭据；命令错误保留退出码或超时时间。
- **迁移失败或事务中断**：保留 `pending.json` 并阻止后续部署。先检查该记录的 phase、事务目录、当前容器镜像、`schema_migrations` 和公网状态。dirty 记录说明 SQL 可能部分执行；依据实际 schema 修复迁移，不能盲目 `force` 或删除 pending。
- **需要人工解除 pending**：先完成数据库一致性核对、恢复匹配的镜像与配置、验证公网，再将实际状态与 `current.json` 对齐并保留事故证据。只有确认不存在未完成写入时才能移除 pending；无法确认时保持阻断。

失败告警按 run id 创建或复用 Issue；选择器本身失败时，告警仍可在 GitHub 托管机上发出。同一 run 再次失败会重开已关闭告警。恢复成功后由维护者核对生产状态并关闭 Issue。

## GitHub 配置与上线边界

Go 检查与漏洞扫描从 `api/go.mod` 读取工具链版本；生产与开发镜像固定同一补丁版本。升级 Go 时同步更新 `go.mod` 和两份 API Dockerfile。

依赖漏洞（Go 的 `govulncheck` 与前端 `pnpm audit --prod`）只告警、不阻断 CI 与发版：发现项写入注解与任务摘要，升级走 dependabot 或人工；只有扫描工具自身执行失败才使 `Dependency Scan` 失败。因此 CI 通过不代表依赖零漏洞，风险需单独跟踪。

工作流文件之外还需维护分支规则、tag 规则、production 环境与 runner 权限。此次代码改造不修改这些仓库设置：

- `release/2.0` 必须要求 `Backend (Go)`、`Frontend (React)`、`CI Gate` 通过；更名 required check 时，含新名称的提交推送后立即更新 ruleset，并让其他开放 PR 同步基线，否则它们会一直等待旧名称；建议启用合并前更新分支，避免旧绿色检查绕过新基线。
- production 应限制允许部署的引用与执行者，并按团队需要设置审批；公开仓库的 self-hosted runner 不应用于不可信 PR 代码。
- 保护发布 tag，限制创建、修改与删除权限。Actions 固定完整 SHA，由 Dependabot 提供升级 PR。
- `RELEASE_PLEASE_TOKEN` 用于候选指针、Release 附件、release PR 标签和维护工作流。除仓库内容、PR/Issue 与 Actions 权限外，创建包含工作流变更的 Release 需要 classic PAT 的 `workflow` scope，或 fine-grained PAT 的 Workflows 写权限；不能改用只有 `contents: write` 的 `GITHUB_TOKEN`。

`Deploy` 只接受同仓库 `release/2.0` 的成功 CI 事件，或明确的手动请求。读取 artifact 时同时核对真实 run、workflow、源码 SHA、当前 attempt、每个必需任务和归档 digest，拒绝 PR 证据或跨 SHA 复用。旧 tag 不自动触发发布；手动操作统一指定 `--ref release/2.0`。首次验证观察 CI 清单、候选 SHA、Release 附件、生产归档和公网检查。本地测试不代表生产事务已演练。

## API 文档同步

`publish-apidocs.yml` 在主干候选 Deploy 成功完成且生产 deploy job 确实执行成功后独立运行，也可手动触发。仅候选过期而跳过部署的运行不会触发推送。它读取生产 `/api/v1/openapi.json` 并推送 Apifox，失败不回滚部署；实际文档以读取时的线上版本为准。

配置 `APIFOX_ACCESS_TOKEN`，账号须有目标项目管理员权限；未配置则跳过并告警。同步使用 `deleteUnmatchedResources=true`，手工增加但不在代码中的接口会被删除。

## npm 独立包发布

`@violetjs/inkline` 与 `@violetjs/react-tweet` 使用各自 `web/packages/<包>/package.json` 的版本，不跟随站点 release-please。`publish-npm.yml` 仅接受手动触发；默认 dry-run 跟随 `SELF_HOSTED_RUNNER`。正式发布限定 `release/2.0`，构建和签发固定在 GitHub 托管机，以满足 [npm provenance 的要求](https://docs.npmjs.com/generating-provenance-statements/#provenance-limitations)。

### 首次配置

1. 确认 npm 账号拥有 `@violetjs` 作用域及目标包的发布权限。未验证账号权限前，本地打包通过不代表能发布。
2. 在 GitHub 创建 `npm` environment，限制发布分支为 `release/2.0`，按需设置 required reviewers。
3. 在每个包下次正式发布前，到该包的 npm Settings → [Trusted publishing](https://docs.npmjs.com/trusted-publishers/) 添加 GitHub Actions：组织 `VOD-Studio`、仓库 `violet`、工作流 `publish-npm.yml`、环境 `npm`，允许 `npm publish`。两个包分别绑定，新绑定须在 2 天内首次成功发布，dry-run 不算。无需配置发布 token。
4. 将发布配置、示例图和文档合入公开的 `release/2.0`。两包 README 的在线图片/API 链接指向该分支；未合入时，新文件不会出现在 npm 页面引用的地址上。

### 发布前验收

开发脚本使用 Node.js 22.18+，CI 使用 Node.js 22 与 pnpm 10。先更新目标包自己的版本，并把 CHANGELOG 中该版本的 `Unreleased` 改为发布日期；npm 同名同版本不能覆盖。README 为用户文档，开发说明和发布记录分别留在包内 DEVELOPMENT 与 CHANGELOG。

```bash
make inkline-check inkline-test inkline-consumer
make react-tweet-check react-tweet-test react-tweet-consumer
```

`consumer` 会校验 README 与示例源码，再打包并在工作区外安装 tarball，验证公开类型和实际消费。修改示例后，分别执行 `make inkline-examples`、`make react-tweet-examples` 重新生成图片并同步双语 README；推文截图需要 Playwright Chromium。生成物随所属包提交。

需要单独检查分发文件时：

```bash
make inkline-pack NPM_PACK_DEST=/tmp
make react-tweet-pack NPM_PACK_DEST=/tmp
```

### 手动发布

先 dry-run，`version` 必须与所选提交的包版本完全一致：

```bash
gh workflow run publish-npm.yml --ref release/2.0 \
  -f package=inkline -f version=0.2.0 -f dist_tag=latest -f publish=false
```

核对运行中的测试、独立消费结果、tarball 文件清单和目标版本。确认后用同一已审核版本显式发布：

```bash
gh workflow run publish-npm.yml --ref release/2.0 \
  -f package=inkline -f version=0.2.0 -f dist_tag=latest -f publish=true
```

推文组件将 `package` 改为 `react-tweet`，`version` 改成其实际版本（初始为 `0.1.0`）。上面的数字只是当前版本示例，不是自动计算的下一个版本；预发布版本使用 `dist_tag=next`。工作流会重新检查所选提交，不自动改版本、创建 tag 或推送代码。只有正式发布作业使用 `npm` 环境和 OIDC。它校验 `pnpm pack` 产物的 SHA-256，再用 Node.js 24 自带的 npm 直接发布该文件并生成 provenance，不重新构建。

发布后用 `pnpm view @violetjs/inkline@0.2.0 version dist.integrity`（或对应推文包与版本）核对 registry 结果，并在全新消费项目安装验证。失败时先看是否已经成功写入 npm：已写入的版本不能重发，需修正后递增版本；未写入的鉴权失败先核对该包的工作流、环境和发布授权。确认依赖旧 token 的包都已切换后，再撤销旧 token 并删除对应的 GitHub secret。


## Release notes 改写规范

release-please 的 CHANGELOG 粒度 = commit：功能/修复 PR 用 merge commit 合并时,分支上每个发版型 commit 都平铺进段落（v2.4.0 曾 25 条流水账上线,读者视角全是噪音）。因此 **release PR 合并前,先把新段落改写为功能聚合风格**（在 release PR 分支上 commit,squash 合并后段落即为最终态；发布协调器从冻结候选的 CHANGELOG 提取该版本章节作为 Release body）。

改写原则:

- **读者视角**:写用户可感知的能力,不写 commit 流水账。
- **删中间态,保独立条目**:修本轮开发自引入问题的 commit、lint/CI/重构收尾等内部维护条目,一律不写入;每个用户可感知的能力独立成条,不为凑少而合并成顿号长句（scope 重复由网站 UI 聚合分组承担）。
- **保留 `**scope:**` 前缀与 `([#N](url))` issue 引用**:网站 /changelog 页依赖这两种格式渲染（scope 聚合分组、行尾引用小链接）;任务号 Tn/PRD 号等过程标注删去。
- **scope 中文化**:commit 的 scope 是英文模块名（diagram/deploy/web）,读者看不懂;改写为 release notes 时译成可读中文名——diagram→图块、web→网站、header→页头、theme→主题、toc→目录、deploy→部署、subscription→订阅、releases→发版、changelog→更新日志。commit message 本身不变,中文化只发生在 release notes 改写环节。
- **删 commit hash 引用**:`([abc1234](commit-url))` 读者不关心,改写时直接删（后端渲染时本也会剥离）。
- **保留版本标题行** `## [x.y.z](compare-url) (date)`:release-please 按此解析版本段。

已发布版本的补改:release-please 不会重写已发布段落,可直接在 `release/2.0` 上改 CHANGELOG.md 历史段落,并同步 `gh release edit <tag> --notes-file <file>` 更新 GitHub Release body（网站 changelog 数据源是 Releases API,Redis 缓存 ~1h 后自动刷新）。
