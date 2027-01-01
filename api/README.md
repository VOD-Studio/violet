# Violet API

Violet 的 Go 后端，负责内容发布、用户权限、社区互动、媒体处理与 MCP 服务。HTTP 服务使用 Chi，业务代码按 DDD 分层，通过手工容器装配。

[快速开始](#快速开始) · [配置](#配置) · [接口与认证](#接口与认证) · [数据库迁移](#数据库迁移) · [项目结构](#项目结构)

## 快速开始

以下命令均在**仓库根目录**执行。后端依赖 PostgreSQL 16 和 Redis 7；容器开发不要求本机安装 Go。

### Docker 开发

准备 Docker Compose（支持 `watch`）和 Make，先生成环境文件：

```bash
make env
```

编辑根 `.env`，至少修改 `DATABASE_PASSWORD`。需要初始管理员时，设置 `SUPERADMIN_ENABLED=true`，并填写管理员用户名、邮箱和密码；配置示例见 [../.env.example](../.env.example)。

只启动 API 及其依赖：

```bash
docker compose -f docker-compose.dev.yml up -d --build api
docker compose -f docker-compose.dev.yml watch --no-up api
```

Compose 负责启动数据库和 Redis；API 在开发环境自动应用迁移。源码由 Compose Watch 同步到容器，再由 Air 重编译。仅启动容器、不运行 Watch 时，后续宿主源码修改不会自动进入容器。

另开终端检查服务：

```bash
curl --fail http://localhost:9090/api/health
docker compose -f docker-compose.dev.yml logs -f api
```

需要同时开发前端时，使用根目录的 `make docker-dev` 启动整套环境，不要再启动另一套占用相同端口的服务。

### 本机 Go 开发

需要 Go 1.26.10+，数据库和 Redis 仍使用 Docker。配置好根 `.env` 后执行：

```bash
make up
make migrate
make api
```

`make api` 执行 `go run ./cmd/server`，不会监听文件变更；热重载使用容器内的 Air 配置。

## 配置

| 文件 | 职责 |
| --- | --- |
| [config.yaml](config.yaml) | 配置键、非敏感默认值及对应环境变量说明；随镜像分发 |
| [根 .env 示例](../.env.example) | 数据库凭据、密钥与环境差异；真实 `.env` 不入库 |
| [开发 Compose](../docker-compose.dev.yml) | 容器网络、服务依赖、源码同步与开发环境变量 |

读取优先级为：**进程环境变量 → 根 `.env` → `config.yaml` → 代码默认值**。启动日志显示配置来源与脱敏后的值。

邮件、OAuth、Web Push、Kite 音乐和代码沙箱需要各自的外部配置。生产还要求签名密钥、真实 CORS 来源与安全 Cookie，不能直接沿用本地默认值。配置校验见 [config/config.go](config/config.go)，服务器前置条件见[部署手册](../docs/deploy/manual-deploy.md)。

## 接口与认证

### 聊天房间的管理

本站私有房间的管理接口都在 `/chat/conversations/{id}` 下，房主和房管可用，频道和跨站房间不适用。权限和规则的判断集中在 [room.go](internal/domain/chat/room.go)。

| 接口 | 用途 |
| --- | --- |
| `GET …/management` | 一次取回加入申请、待处理的举报、不能再进来的人和最近的管理记录 |
| `PATCH …/rules` | 改全员禁言、慢速模式和进房审核 |
| `PUT …/owner` | 转让房主，只有房主能用 |
| `POST …/join-requests/{userId}` | 同意或拒绝加入申请 |
| `DELETE …/bans/{userId}` | 放行 |
| `POST …/messages/{messageId}/report` | 举报，任何成员可用；`DELETE` 表示没有问题 |

- 打开进房审核后，普通成员的邀请返回 `202`，被邀请的人同意后才出现在房间里。
- `DELETE …/members/{userId}` 接受 `clear_messages` 和 `ban`。被移出的人保留成员记录，会话的 `removed` 写明时间和操作人，读取消息时只给移出之前的。
- 有变化时向房主和房管推 `management.updated`，删光某人的消息时向全体成员推 `messages.cleared`。

### Kizuna 聊天联邦

配置 `KIZUNA_DOMAIN`、`KIZUNA_ADAPTER_LISTEN`、`KIZUNA_LOCAL_URL` 和 `KIZUNA_ADAPTER_SECRET` 后，API 在独立的私有监听地址提供 `/adapter/v1`。边车和适配器共用至少 32 字节的 Bearer 密钥。群房间开启联邦后，事务发件箱供边车长轮询拉取。

输入框的 `/` 命令提示来自 `GET /chat/conversations/{conversationId}/commands`：本站自动账号的命令向 MofuBot 查询，其他站点的机器人由边车通过 `ext.bot.commands` 能力查询。对方或边车没有这项能力时不显示它的命令，聊天不受影响。

成员是不是机器人由所在站点声明，本站把声明存在影子用户上。边车默认不让机器人加入跨站群，所以群房间会上报 `bot_admission`，允许成员邀请机器人；升级前已经互联的群由 207 号迁移补发一次。其他站点的机器人由对方管理，本站不能关闭它的发言权限。

机器人的回复生成到一半时，用 `core.draft` 把当前全文发给其他站点，写完后由带相同事务 ID 的消息取代，失败时撤回。草稿不落库也不重试，对方不支持时只会看到写完的消息。收到的草稿以 `message.draft` 事件推给在线成员，正式消息到达后再来的草稿会被丢弃。

文字消息另外带上 `mentions`，列出提及的联邦地址，持有方据此判断消息有没有 @ 某个机器人。机器人自己的发言不带，避免两边的机器人互相唤醒。

房间里的机器人申请权限，或在执行前请人确认时，边车写入一条 `kizuna.ext.card.create` 消息，消息 DTO 的 `card` 字段带上卡片内容与提到的人。答复走 `POST /api/v1/chat/conversations/{id}/federation/actions`（`kind` 为 `card`），撤回与收回走 `…/federation/cards/{messageId}/withdraw|revoke`。拥有 `admin:access` 权限的账号算站点管理员，只有他们能同意本站房间收到的权限申请。

后台路径 `/api/v1/admin/chat-federation/peers` 代理边车运行时白名单。读取需要 `chat:federation-view`，写入还需要 `chat:federation-manage`。生产初始化、反代和验收见[发布手册](../docs/deploy/release-runbook.md#kizuna-聊天联邦)。

跨站图片由 Kizuna 拉取。浏览器通过消息响应中的同源 URL 查看图片，每次读取都校验房间成员身份。

跨站文件以 `application/octet-stream`（或带 `kind=file` 的媒体项）传输，边车的 `media.allowed_mime` 需要包含它，发布脚本会自动补上。文件消息的 `fallback_text` 带有文件名、大小和签名下载链接，供不认识文件消息的站点显示；链接不需要登录，消息删除后失效。允许的类型和大小上限在 [chat_file.go](internal/domain/upload/chat_file.go)。

### MofuBot 智能助手

配置 `MOFUBOT_URL`（API 访问 MofuBot 的地址）与 `MOFUBOT_SITE_KEY` 后，API 主动连接 [MofuBot](https://github.com/VOD-Studio/MofuBot)：登记功能、推送公开内容并领取调用。`MOFUBOT_PUBLIC_URL` 是浏览器访问它的地址，默认 `/mofubot`。未配置时 `GET /mofubot` 返回空数据，页面不加载聊天窗口；窗口本身默认关闭，在 MofuBot 后台开启。

同时配置 `MOFUBOT_ADMIN_TOKEN` 后，拥有 `system:manage` 权限的管理员可以从 **后台 → 设置 → 智能助手** 直接进入 MofuBot 后台，并让它沿用站点的 LLM 设置。凭据只留在服务端，浏览器拿到的是一次性登录码。

- **开放范围**：功能由 OpenAPI 文档生成，每个接口在 [policy.txt](internal/infrastructure/mofubot/policy.txt) 登记开放方式。新增接口没有登记时测试会失败；密码、令牌、数据库恢复等接口不开放。
- **执行身份**：调用带着用户自己的登录会话走完整的 HTTP 处理链，权限、限流和审计与用户直接操作一致。MofuBot 只拿到 10 分钟有效的签名身份，看不到会话。退出登录、改密或停用账号时，API 会通知它撤销这些身份；通知送不到就重试，最迟 10 分钟后自然过期。
- **确认**：登记为 `confirm`、`danger` 的操作先保存参数，由用户在页面上批准后执行。确认结果由浏览器直接交给 API，MofuBot 不能代为批准。
- **聊天与推文**：它以自动账号 `MOFUBOT_USERNAME`（默认 `mofu`，不存在时自动创建）发言，在 **后台 → 设置 → 智能助手** 里改名、换头像、改简介或停用。只转交它是成员的会话；群聊里按用户名邀请它，频道在「聊天频道」里选中它。推文或评论 `@mofu`、评论它的推文、回复它的评论时，它会在评论区回复。群聊里它默认会主动接话，积极程度在 MofuBot 后台按聊天室设置。它的回答边写边更新同一条消息，附带思考和检索过程，会话里的人都能看到；展示多少、是否边写边显示在 MofuBot 后台「网站 → 设置」调整。中途的更新只推给在线成员，写完才发浏览器通知。支持草稿的其他站点也能看到正文逐步写出，思考和检索过程不同步。跨站群聊同样可以邀请它，对端成员的消息和 4 MB 以内的图片也会转交。它发出的动图和较大的图片先用 ffmpeg 压成 WebP，方便对端下载；运行环境没有 ffmpeg 时发送原图。
- **停下和同意**：连接时声明 `chat_controls: true`。`POST /chat/conversations/{id}/messages/{messageId}/stop` 让正在写的回答停下，提问的人、房主和房管能用；它要执行需要同意的事时，只有提问的人能经 `…/approvals/{approvalId}` 答复。这两个动作转给 MofuBot 的 `/v1/site/chat/stop` 与 `/v1/site/chat/approvals/{id}`。对方不认识（版本较旧，或回答已经结束）时，停下由本站直接收尾，同意则提示已经失效。
- **回答的附加内容**：计划、命令输出、文件改动、备选答案、推荐的东西、模型与用量存在消息的 `bot_reply` 里。字段都可以没有，旧版本发来的过程照常显示。输出和改动按上限截断。
- **排队**：连接时声明 `chat_queue: true`。它正在回答时，后来的问题排在后面，MofuBot 每次给出完整清单，API 存进 `chat_bot_queue` 并只推给在线成员，消息上的 `bot_queued` 就是这个。`POST …/messages/{messageId}/answer-next` 转给 `/v1/site/chat/next`，让它停下正在写的、先回这条，只有发这条消息的人能用；它正在回应别人时返回 409。会话列表的 `active_replies` 给出还在写的回复。排队和回复都以 40 分钟没有更新算中断。
- **没写完的原因**：结束时的 `reason` 分为 `model`、`quota`、`length`、`approval`、`timeout`。写到长度上限时正文照常算作回答，该发的通知照发。
- **聊天室代办**：成员 @ 它办事时，MofuBot 只说明是哪条消息提出的，API 按站内记录查出发送者，在聊天室里回复确认链接。只有他本人能查看详情和同意，30 分钟内有效，同意后用他当时的登录会话执行。查询类功能、自动账号和其他站点的成员不能代办，管理功能要求对方能进入后台。本站的群聊另有移出成员、修改群名、撤回消息和退出聊天室，参数填名字即可：前两项只有群主能用，撤回只给有 `chat:manage` 权限的人；发卡片前先核对资格，不够就直接说明，卡片上写成员的名字而不是编号。
- **跨站群的功能目录**：Violet 按群所属站点提供的能力、参数和当前授权转交工具，不把任何站点的功能名单当作默认值；空目录表示对方没有开放功能。后台保留对端功能的分类、发起人条件、版本、审批和委托声明，模型只会收到这条发言实际能提出的操作。暂不能用的功能会附上原因，例如对方没开放审批、功能需要全站授权，或本站读不到现有置顶列表，不能安全地替换置顶。对接字段是 `/v1/site/chat` 顶层 `peer` 和只读说明 `function_notes`。
- **跨站群按需授权**：成员在对方持有的群里 @ 机器人或回复它，直接说要办什么。缺少群授权时，只为当前群和这一项功能申请，由对方站长或符合条件的群主答复。普通成员只有在持有方已开放单次审批时，才可为自己没有直接执行资格的功能发起申请；具备本站管理员身份的成员，也可尝试申请对方已开放委托的功能。已有申请时不覆盖，也不排队代办。批准机器人权限不等于批准操作：真正执行前，Violet 重新核对原消息、群归属、成员资格、功能版本、权限和指挥设置。原消息只可在发出后 10 分钟内续办一次，过时批准的权限仍有效，但要重新提出操作。
- **单次审批和委托**：已有机器人授权但发话人没有直接执行资格时，如果持有方开放了单次审批，先等群主或对方站长同意本次操作，再由发话人本人确认；这不会获得长期管理资格。只有持有方在授权时明确同意委托，本站管理员才能按委托直接进入本人确认。只支持委托、但尚未获委托时，要重新申请并由持有方明确同意。旧站未声明审批或委托时不会放宽权限。
- **后台查看和管理权限**：「渠道 → 网站 → 权限」分别展示全站和单群的授权、期限、委托及最近一次申请。提前申请全站授权需要对方站长批准，只覆盖对方持有的群；只能全站申请的功能不会由群聊自动申请。撤回只影响待答复申请；交还只影响所选范围直接授予的权限，不会交还从全站继承的权限。暂停不撤回也不交还对端授权，但禁止本站使用该功能或自动申请；交还后也会暂停，直到管理员主动恢复。两个范围可以分别暂停，全站暂停不能靠在单群恢复绕过。MofuBot 接入协议用 `pause`、`resume`、`release` 和显式的 `functions` 列表，指定 `site` 及可选的 `room_id`。
- **跨站指挥设置**：MofuBot 的「只听本站管理员」为默认设置，可按群所属站点覆盖。Violet 每次发起操作或续办前，读取 `/v1/site/chat/policy` 的当前 `enabled`、`admins_only`、`peer_admins_only`；仅限本站管理员时，外站用户即使是群主也不能指挥。放开该限制不会代替持有方的执行、审批或委托校验。
- **卡片与发布**：它分享歌曲和推文时发站内卡片。它还能用自己的账号发推文和文章，图片一并附上；默认每晚发一篇日记，时间、去处和白天的动态数量在 MofuBot 后台「网站 → 日记」设置。能进入后台的用户可以在聊天里让它发布，其他人不行。手记不显示作者，所以没有开放给它。停用这个账号后它不能再发布。
- **聊天室插件应用**：连接时声明 `rooms: true`，并在收到 `room` 事件后向 `/v1/site/rooms/{id}/result` 实时核对自动账号与目标用户的当前会话成员资格（群聊按房主或房间管理员、频道按站点管理员判定管理权限），不缓存结果；聊天室不存在、已归档或跨站只读、机器人不在其中或成员已离开/被禁言时统一返回无权访问。
- **绑定其他平台的账号**：登记网站时把绑定页 `/link-account` 告诉 MofuBot，它在 Telegram、QQ 等平台上会把这个地址发给想绑定的人。页面核对登录的账号，再调用 `POST /mofubot/links` 拿一次性链接；用户回到平台上确认后才算绑好，那里念出的名字带着用户名，显示名相同也认得出。`GET /mofubot/links` 列出各平台由谁接待和自己的绑定，`DELETE` 解除，设置页的「账户与安全」里也能操作。绑定只让它在私聊里想起网站上的记忆，不能替用户操作本站。
- **表情**：连接时把 `GET /emojis` 里的图片表情登记给 MofuBot，它在消息里写 `[名称]`，显示和跨站转发与普通成员一致。用户的自定义表情不登记；增减目录后，下次连接时生效。
- **语音**：MofuBot 有语音合成模型时会发语音消息，API 先用 ffmpeg 转为 mp3；成员发的语音随消息转交（不超过 10 MB），由它识别。
- **文件**：连接时声明支持聊天文件。群聊与私聊中成员（含跨站群对端成员）发出的文件，10 MB 以内会读取内容随消息转交，超出上限或读取失败时只附带文件名；MofuBot 发出的文件按站内聊天文件白名单与 10 MB 协议上限校验后落盘发送，拒绝或失败时回退为文字提示。
- **点歌**：配置了 Kite 时，有人点了 MofuBot 不会的歌，API 在启用的展示歌单里按歌名、歌手和版本找，下载完整音频（不超过 20 MB）交给它翻唱副歌；展示歌单里没有的歌、只能试听或没有播放权的歌不提供。只有部署了翻唱服务，MofuBot 才会来要。
- **更新日志**：每 10 分钟读取一次 `GET /releases`，把已经上线的版本登记给 MofuBot，供它回答和在群里通知。比正在运行的版本更新的还没有部署完，不登记；读不到时保留上次的。
- **公开内容**：以访客身份读取公开接口，因此草稿、隐藏与需登录的内容不会外传。内容变化后几秒内同步，另外每 10 分钟核对一次。

### 接口入口

服务默认监听 `:9090`。下面的资源接口均位于 `/api/v1`，健康检查、MCP 与媒体地址不应机械地拼上此前缀。

| 入口 | 用途 |
| --- | --- |
| `GET /api/health` | 无鉴权健康检查 |
| `GET /api/v1/openapi.json` | 当前服务的 OpenAPI 描述，可导入 API 调试工具 |
| `/api/v1/auth` | 登录、会话、资料与账户管理 |
| `/api/v1/admin` | 管理接口，使用会话、管理员身份与具体权限点校验 |
| `GET /api/v1/admin/stats/overview` | 依权限返回连续 60 个站点自然日的浏览、评论与公开发布数据；目标取自基础设置的 `overview_view_goal` |
| `/uploads/` | 默认媒体路径，由图片服务处理 |
| MCP | 按 PAT 权限开放，地址和客户端配置见 [MCP 指南](../docs/guides/mcp-servers.md) |

完整字段、参数和状态码以 OpenAPI 为准；定义在 [internal/openapi/](internal/openapi/)，路由注册在 [internal/interfaces/http/routing/](internal/interfaces/http/routing/)。

### Cookie 与 CSRF

| Cookie | 内容 | 浏览器脚本可读 |
| --- | --- | --- |
| `violet_session` | 不透明 Session ID，服务端在 Redis 查验 | 否（HttpOnly） |
| `violet_csrf` | 写请求需回传至 `X-CSRF-Token` 的令牌 | 是 |
| `violet_uid` | 用户 ID，不作为鉴权凭据 | 是 |

真实请求会滑动续期，不轮换 Session ID；绝对寿命由 `session.max_ttl` 控制。修改或重置密码会撤销该用户的全部会话。

注册邀请链接：`POST /admin/invites` 生成（需 `user:invite`；默认 7 天、不限次数、注册后为 `user`，可设 `author`），令牌只在响应里出现一次；`GET /admin/invites` 列出并附注册的账号，`POST /admin/invites/{id}/revoke` 撤销。注册页用 `POST /auth/invites/preview` 预检并给出不能用的原因。站点设置 `registration_invite_only` 开启后，`POST /auth/register` 与第三方首次登录建号都必须带 `invite_token`；邮箱注册在 `verify-email` 时核销并授予角色，第三方首次登录建号后立即核销。生成、撤销与核销写入操作日志。

SSR 使用 `GET /auth/session` 只读探活，**不续期、不写 Cookie**。不要用会续期的客户端探活接口替换它。MCP 使用独立的令牌认证，不与浏览器 Cookie / CSRF 混用。

公开站点设置下发可供登录使用的 OAuth `client_id`，不下发密钥。GitHub 缺少 ID 或 secret、Google ID 为空或格式不匹配时，对应值为空；前端还需遵守各提供方的登录开关。这不是上游可用性探测。

REST 端点可用 `middleware.PATAuth` 复用 MCP 的 `PATVerifier`，再用 `RequireScope` 精确断言权限。成功后上下文包含持有人 ID 和 scopes，异步更新令牌最近使用时间；伪造、缺失或过期令牌返回 401 JSON，权限不足返回 403 JSON，存储故障返回 500。`usage:write` 只授予用量上报，不包含其他写权限。

### 验证邮件

注册、匿名评论和匿名友链共用验证码邮件；找回密码使用同一版式的重置说明。Resend 同时接收 HTML 和纯文本，有效期与 Redis 存储使用同一常量。邮件不依赖外链图片，验证码可直接选取和复制。

### 响应与分页

普通 JSON 成功响应使用 `data` 信封；分页信息位于 `meta.pagination`。错误响应使用 `error`、`message`，可附带 `request_id` 与字段错误 `details`。

- 后台分页使用 `page` / `limit`，返回总量与页数。
- 游标流使用 `cursor` / `limit`，通过 `has_more` / `next_cursor` 继续读取。
- 204、SSE、文件下载与媒体重定向不套普通 JSON 信封。

新增 Handler 复用 [response](internal/interfaces/http/response/) 的响应与错误辅助函数，分页规则复用 [domain/shared](internal/domain/shared/)。

`POST /api/v1/link-cards/lookup` 公开批量读取最多 10 个 URL 的网页预览，仍需 CSRF cookie。返回 `cards`、`pending`、`unavailable`：仅 pending 继续查询。网页断流时保留已读完的标题或摘要；尚无可用内容时，断流或单次超时最多补抓一次。上游 403、429 不重试。空页面和抓取失败都保留旧预览，退避期间不重复抓取。成功快照默认缓存 7 天，过期惰性刷新；封面校验后缓存到本站。

聊天链接的专用只读解析要求 Session 登录：`GET /github/repos/{owner}/{repo}` 返回公开仓库信息，服务端缓存 5 分钟并复用链接预览限流；`GET /tweets/external/resolve?url=` 复用 X 原文快照与媒体代理，不签发发布凭证、不创建时间线推文，也不要求 `tweet:create`。X 只读解析使用独立的 `x-resolve` 额度，默认每用户每分钟 60 次，支持运行策略调整；缓存读取同样受此额度保护，但不消耗发布预览的分钟或滚动日额度。

登录后，`GET /link-cards/bilibili?ref=` 接受 BV 号、av 编号或 `b23.tv/短码`，返回视频编号和可用的公开资料。`GET /link-cards/bilibili/related?id=` 按编号返回最多五条相关推荐。两者共用链接预览限流，不使用表情同步账号，不代理视频流。播放和登录由 B 站官方播放器或原站处理。

### 推文公开时间线

`GET /api/v1/tweets` 接受 `sort=latest|hot|images`，省略为 `latest`。最新和有图按 `created_at DESC, id DESC` 继续游标；有图只收本站推文自身的图片，不把引用、X 原文或链接封面算作配图。三个视图均先过滤公开数据再分页，游标不能混用。

热门取近 30 天的公开推文，按点赞数、公开评论数及公开引用数之和降序，分数相同按发布时间和 ID 降序。Redis 每分钟共享一份只含推文 ID 的顺序快照，保留 15 分钟；翻页仍读取当前可见数据。游标失效返回 `409 TWEET_HOT_CURSOR_EXPIRED`，客户端不带游标重新加载。推文响应不进入 HTTP 缓存。

公开内容各有一个检索接口：`GET /api/v1/posts/search`、`/tweets/search`、`/galleries/search`，参数是 `q` 与 `limit`，`q` 为空时返回空列表。推文检索另接受 `cursor`，按时间倒序；图集检索在标题、简介、地点和图片说明里找。`GET /api/v1/publications` 可用 `kind=article|note|gallery` 只取一类，其他值返回 400。

`GET /api/v1/tweets/pinned` 返回当前置顶推文，没有时 `data` 为 null。已隐藏的推文不进入任何公开读取路径（时间线、话题、侧栏、引用展开、公开主页）；作者本人读详情和自己的主页时仍能看到，`hidden` 为 true；评论区（列表、回复、发评论）对他人同样返回 404。被引用推文已隐藏时，引用方带 `quoted_hidden: true`。

后台推文管理：`GET /admin/tweets`（`tab=all|mine|others|hidden|external`、`keyword`、分页，需 `tweet:view`）与 `/admin/tweets/counts`；`PUT|DELETE /admin/tweets/{id}/pin` 需 `tweet:pin`，全站只保留一条置顶；`POST /admin/tweets/hide|restore` 需 `tweet:hide`，`POST /admin/tweets/delete` 需 `tweet:delete-any`，请求体 `{ids}` 一次最多 100 条。置顶、取消置顶、隐藏与恢复都写入操作日志。

`GET /api/v1/tweets/sidebar` 返回 `authors`、`topics`、`images`。作者和话题统计近 30 天的公开推文，最多各四项；图片取公开推文最近六张自身配图，不受当前时间线筛选或分页影响。

`GET /api/v1/tweets/{id}/context` 公开返回 `data.author`（`username`、`display_name`、`avatar_url`、`bio`、`tweet_count`、`received_like_count`）与 `data.quotes`。作者统计覆盖其当前全部公开推文，不限时间或分页；获赞是各条公开推文的现有点赞数之和，同一用户对不同推文的赞分别计入，不计评论或回应。

`quotes` 至多六条，按 `created_at DESC, id DESC` 排序，只返回直接引用该推文且作者未注销的现存推文。每条包含 `id`、`author`（`username`、`display_name`、`avatar_url`）、自身 `content` 与 `created_at`，不展开嵌套引用或 X 原文；无引用返回 `[]`。详情主推文不存在或作者已注销时返回 `404`。

`POST /api/v1/tweets/{id}/views` 接受带 CSRF 的游客或用户请求，按推文和受信 IP 在 30 分钟内去重，返回持久化的 `{view_count}`。列表、详情 GET、SSR 和预取不增加计数。

### 公开图集

`GET /api/v1/gallery-summary` 返回实际已发布图集数量 `album_count` 和图片项数量 `image_count`。精选取已发布列表第一本；发现顺序以首次发布时间降序、ID 降序为准。`GET /api/v1/galleries` 与 `/galleries/{slug}` 读取已发布快照；地点随版本保存，未发布的内容修改不会改变公开快照。

### 公开友链

`GET /api/v1/friend-links` 仅返回已审核通过的站点，不返回申请人邮箱。无分页参数时保持原列表响应；使用 `page`、`limit` 或 `sort` 时返回分页结果。`sort=updated` 按有效的最近 RSS 发文时间排序，无记录排在末尾；`sort=manual` 采用后台配置的顺序。

后台可维护 RSS 地址与站长、回链信息。抓取只访问公开地址并检查每次重定向；站点状态与订阅状态独立。短暂抓取失败保留该订阅上次成功读取的最新发文；替换订阅地址后重新计算。

### 用户公开档案

`GET /api/v1/users/{username}` 返回公开资料、最近半年的 UTC 日活跃统计及当前公开内容分项数量。`GET /api/v1/users/{username}/activity` 接受 `tab=all|posts|tweets|comments|annotations` 与游标，按时间和稳定键倒序合并公开活动。未公开或已移除的内容、未审核通过的评论不纳入。本人可编辑公开所在地、网站与主动填写的常读主题，不公开邮箱或浏览历史。本人也可以分别关闭评论（含推文评论）与批注在主页上的展示（`PATCH /auth/profile` 的 `show_comments`、`show_annotations`），关闭后动态、分项数量与收到的回应同时排除，档案返回同名字段供前台隐藏对应页签。

### 博客公开浏览筛选

以下路径均相对于 `/api/v1`，响应保持 `data` 信封；列表分页仍使用 `meta.pagination`：

| GET 路径 | 筛选与响应 |
| --- | --- |
| `/posts` | `page/limit/tag/source/sort`；未软删除的已发布文章，默认精选（置顶）优先，再按持久化 `sort_order ASC,published_at DESC,id DESC`；`sort=latest` 只按 `published_at DESC,id DESC`，其他非空值返回 400。列表项透出可选 `canonical_url`，缺省/空串为原创 |
| `/posts/filters/tags` | 仅按 `source` 聚合，忽略当前 `tag`；`data` 为 `{slug,name,count}[]`，按 `count DESC,slug ASC` 排序，零计数不返回 |
| `/posts/archive` | `tag/source`；返回 `{years: number[], months: {year,month,count}[]}`，仅含匹配公开文章的年份和各月篇数，倒序；年月一律按 UTC 算 |
| `/posts/archive/{year}` | `tag/source`；返回原 `{year,count,items}`，仅含匹配公开文章，年份按 UTC 算，按 `published_at DESC,id DESC` |
| `/series` | `page/limit/tag/source/sort`；`sort=latest` 最近有新章节的在前，没有公开章节的在最后，其他非空值返回 400；有筛选时须含至少一篇同时匹配的已发布、未软删除章节，系列自身也必须已发布；`chapter_count` 仍是整书公开章节数，无筛选保留空书 |

`source` 可为 `all/original/repost`，省略或空串等同 `all`；其他非空值返回 400。原创对应 `canonical_url IS NULL` 或空串，转载对应非空值。标签聚合以去重后的文章计数，不泄露草稿、归档或软删除文章的标签；筛选和计数均在数据库完整集合上执行，再分页。资源 API `/series` 与 `/posts/{slug}` 不随页面路径迁移。

`series` 是博客系列目录的保留 slug。创建文章时，自动生成或显式传入该 slug 均按现有冲突规则分配 `series-2` 等可用后缀，不覆盖或改写存量文章；部署新页面路由前须确认目标数据库没有占用 `series` 的旧文章。

### 后台标签用量

`GET /admin/tags` 与 `GET /admin/tags/counts` 需 `tag:view`，接受 `keyword`（名称或 slug 子串，大小写不敏感，通配符按字面匹配）；列表另接受 `usage=all|in_use|idle` 与 `page/limit`，按 `id ASC`。`post_count` 只计已发布且未软删除的文章，`note_count` 只计已发布手记，口径与 `/blog?tag=`、`/journal?tag=` 一致；`last_published_at` 取两者中最晚的发布时间，无关联为 `null`。`topic_tweet_count` 是话题文本等于标签名小写的公开推文数，同名话题不是关联：不参与 `in_use` 判定，改名也不改写推文。闲置即文章与手记关联数都为零。

### 后台公告排期

`GET /admin/announcements` 接受 `state=live|scheduled|ended|inactive`、`keyword`（标题或正文子串）与 `page/limit`，每条带按请求时刻计算的 `state`；`GET /admin/announcements/counts` 按同一关键字返回各状态数量。进行中与前台 `/announcements` 的生效规则一致：启用、未填开始视为立即、未填结束视为不限，起止含边界。未启用只表示开关关闭，不区分从未发布与已撤下。

### 后台导航统计

`GET /admin/stats/navigation?section=overview|content|interaction|resources|management` 沿用后台会话与 `admin:access`。`data.counts` 只含所选面板有权查看的实际栏目，以站点路由 `/admin/...` 为键；无权的键缺省，有权但暂无记录才返回 `0`。任一统计读取失败时整次请求失败。排期仍从后台文章列表的定时窗口读取，不在统计端点重复计算。

| 分区 | 口径 |
| --- | --- |
| `overview` | `today_views` 为服务端本地自然日零点起的文章浏览事件数；另含有权查看的评论、友链与订阅待办来源。 |
| `content` | 文章（不含回收站）、手记、系列、图集、项目、标签按管理列表计数；订阅为 `consecutive_failures > 0` 的源数。`draft` 仅在有 `post:view` 且有可编辑草稿时出现：优先本人最近更新的草稿，其次仅持有 `post:update` 才能继续他人的。 |
| `interaction` | 评论和友链只计 `pending`；公告须启用且当前在生效时段内（起止均含边界，未设置的一端不限制）。 |
| `resources` | 未删除的素材、当前权限范围内的表情总数（`emoji:view` 目录表情、`customemoji:manage` 未下架的自定义表情分别计入）、后台展示歌单数。 |
| `management` | 人设、未注销用户、角色、可授予的权限点（非菜单节点）、实时设备、**本人** MCP 令牌、审计记录按相应权限统计。配置页与系统面板不生成计数。 |

所有分区的 `data.pending` 都按该会话的可见来源汇总：`interaction` 为待审评论与待审友链，`content` 为异常订阅。若某组没有任何可见来源，整个组键省略。两个映射始终是对象；`draft` 缺省时不含 ID 或标题。

### 后台文章顺序与预览

`GET /admin/posts` 与公开列表共用置顶优先的手动顺序，后台页面显式以 `limit=50` 开始，不修改接口或其他页面的分页默认值。迁移 157 按发布时间倒序初始化旧文章位置（未发布文章随后按创建时间倒序），新文章通过递减序列获得普通层前端的位置；正文保存、状态切换和版本回滚均不覆盖排序位置。归档年份视图和全文检索保留各自的时间排序。

SQLite 集成夹具在 `AutoMigrate` 后显式补建 `sort_order` 列；模型用 `-:migration` 避免自动迁移覆盖 PostgreSQL 序列默认值。序列分配、并发顺序校验和事务回滚由 PostgreSQL 集成测试覆盖。

`POST /admin/posts/reorder` 沿用 `post:publish` 权限（不凭文章所有权放行），请求为 `{"expected_ids":["原顺序 ID"],"ids":["新顺序 ID"]}`。两数组必须是相同的 2–100 个唯一 UUID，且全部未软删除、属于同一置顶层。事务按 ID 固定顺序锁定这些行，核对原相对顺序后交换它们已占用的位置；页外或筛选外的文章不重排、不删除。非法集合返回 400，文章已删除、置顶层或顺序已变化返回 409，事务失败不部分保存。

置顶复用 `PATCH /admin/posts/{id}/featured` 与 `is_featured`，不引入第二套推荐标记；取消置顶只回到普通层，不改其原排序位置。已发布文章从后台打开 `/blog/{slug}`；草稿和归档文章在后台弹窗通过受 `post:view` 保护的 `GET /admin/posts/{id}` 加载并复用正文渲染器，不伪造公开预览链接。

`GET /admin/posts/{id}/views?page=1&limit=50` 沿用 `post:view` 权限，按文章隔离查询实际 `post_views` 记录（包含回收站文章），按 `created_at DESC,id ASC` 稳定分页；不存在或已硬删除文章返回 404。响应仅含事件序号（字符串）、访问时间、IP 与 User-Agent，不推断登录用户、地理位置或来源。`pagination.total` 是可查询记录数，可能与累计 `view_count` 不同；后台分别展示两者，不补造历史事件。此只读接口不增加浏览量、不修改文章内容。


### 评论回应与排序

文章与推文评论共享 `AggregatedReaction` 读模型，但分别存储于 `comment_reactions` 和迁移 150 的 `tweet_comment_reactions`；推文评论不会写入文章评论外键。

| 方法 | 路径 | 语义 |
| --- | --- | --- |
| GET | `/tweets/{id}/comments/{commentId}/reactions` | 公开读取，校验推文存在及评论归属 |
| POST | 同上 | 登录添加 `{ "emoji_id": 1 }`，幂等 |
| DELETE | `/tweets/{id}/comments/{commentId}/reactions/{emojiId}` | 登录取消自己的回应，幂等 |
| POST | `/tweets/{id}/comments/reactions/batch` | 公开批量读 `{ "comment_ids": ["UUID"] }`，仍需 CSRF |

回应含 `emoji_id`、`emoji_name`、`emoji_url`、`gif_url`、`count`、`self`、`recent_users: [{id,name}]`。最近名单仅含未注销的公开用户，最多 3 名，按回应时间及记录 ID 倒序，展示名为空时回退用户名；匿名读取 `self=false`，空列表返回 `[]`。推文回应只接受已启用系统目录的普通/颜文字与无门槛旧目录项，不接受会员、购买或私人表情。

推文批量回应按 UUID 去重并保留首次出现顺序，每次最多 100 个唯一评论、请求体最多 16 KiB（分别越限返回 400 / 413，沿用统一错误结构）。查询先确认推文本身存在，再以固定次数 SQL 筛选同推文目标并聚合；已删除、不存在或属于其它推文的合法评论 ID 仍有对应结果，`reactions: []`，不会令整批失败或泄露其它推文回应。非法 UUID 返回 400，推文本身不存在返回 404；空输入返回 `[]`。单条读取及写入仍严格校验评论存在与归属，失败返回 404。

`GET /posts/{postId}/comments?type=free&top_level=true` 与 `GET /tweets/{id}/comments` 接受 `sort=latest|hot`（缺省 latest，非法值 400）。hot 在数据库分页前按该评论全部回应记录数降序，再按 `created_at DESC,id DESC` 稳定破同；不维护冗余计数。文章匿名黑洞、自己的 pending、批注/后台/检索与回复 asc/desc 的原有语义不变。

### 手记

网页手记只读取 `/notes`。`GET /notes` 支持组合筛选 `tag`、`type`、`project_id` 和游标 `cursor`。公开列表和详情只返回已发布记录，关联项目删除后保留手记、清除项目关联。创建与修改仍走 `/admin/notes`；修改时省略 `journal` 会保留已保存的分类和踩坑信息。字段定义见 OpenAPI。

`POST /admin/notes/{id}/post-draft`（需 `note:view` 与 `post:create`）以当前用户为作者把手记转为文章草稿：带上正文与标签，踩坑手记按现象、根因、修法、代码追加固定小节，原手记不变。来源记在 `note_post_drafts`，一条手记只转出一篇文章；已转出过时返回 200 与那篇文章（含回收站里的），新建返回 201。文章彻底删除后可以再次转换。`GET` 同一路径返回已转出的文章，没有时 `data` 为 `null`。

### 仓库进展

`GET /journal` 合并已发布手记与公开仓库日卡，按上海日倒序，同日先显示进展。支持 `type=progress`、`project_id` 与游标；`tag` 只查手写记录。列表最多预览六个提交，`GET /journal/progress/{projectId}/{day}` 返回当天完整提交。

自动进展只读取公开项目明确绑定的 `https://github.com/owner/repo`，并在 GitHub 核实仓库公开；不需要 GitHub 令牌。后台启动时同步一批，之后每 15 分钟续跑并分批核对历史。页面只查 PostgreSQL，不访问 GitHub。提交按默认分支的提交者时间、发布按实际发布时间归档；上海周一为一周起点。

项目删除或解除仓库绑定后立即隐藏相关进展；GitHub 确认仓库不可见时同样隐藏。临时失败或限流时，最多沿用 24 小时内核验过的公开快照。

`GET /journal/growth` 供关于页读取同一公开快照。只查与 `releases_repo` 匹配且仍绑定公开项目的仓库（短仓库名用 `github_username` 补所有者）。首轮历史回填完成才返回首次提交、上海日历运行天数与有提交的周；已读到的公开版本可以先展示。发布名称仅为标签时，快照存首条变更，不存发布正文。无提交时运行天数为 `null`，不返回假日期或假版本。

## 业务模块

按用例定位 [internal/application/](internal/application/)，再查看对应领域与适配器；不是每个模块都具有完全同名的四层目录。

| 领域 | 应用层入口 | 职责 |
| --- | --- | --- |
| 身份与权限 | `auth`、`role`、`permission`、`useradmin`、`api_token` | 登录、账户、RBAC、用户管理与 PAT |
| 文章与知识 | `post`、`series`、`note`、`tag`、`markdown` | 文章、系列、笔记、标签与正文转换 |
| 仓库进展 | `repositoryactivity`、`journal` | 公开仓库快照、活动查询与关于页生长历史 |
| 视觉内容 | `gallery`、`persona` | 图集工作稿与公开版本、多语言人设 |
| 评论互动 | `comment`、`commentreaction`、`moderation` | 普通评论、锚点批注、审核、表情反应与全站内容风控规则 |
| 社区与消息 | `tweet`、`chat`、`chatappearance`、`notification` | 推文、X 转发、聊天、自动账号、外观与通知 |
| 项目 | `project`、`roadmap` | 项目资料、路线图条目与关系 |
| 媒体 | `media`、`image`、`customemoji` | 上传、表情目录、图片处理与个人表情 |
| 站点 | `settings`、`announcement`、`friendlink`、`stats` | 配置、公告、友链与统计 |
| 首页资源 | `publication`、`siteidentity`、`siteimpression` | 发布物投影、公开身份与匿名印记 |
| 外部内容 | `subscription`、`github`、`releases`、`music`、`linkpreview` | RSS、GitHub、版本记录、Kite 音乐与共享网页预览 |
| 实时状态 | `presence` | Nowbeam 上报接收、设备凭证与公开推送 |
| 窗 | `window` | 站长城市的天气（Open-Meteo）、窗外照片与敲窗通知 |
| 抽签短链 | `drawpreset` | 抽签配置短码存取与跨设备还原 |
| 简历 | `resume` | 多用户简历工作稿/发布版、公开展示与服务端 PDF 导出缓存 |
| 智能助手 | `mofubot` | 登记功能、签发身份、执行确认与同步公开内容 |
| 开放与运营 | `mcp`、`coderunner`、`audit`、`system` | MCP、沙箱、审计、数据库运维 |
| 个人用量 | `omp_usage` | PAT 批量摄取、个人会话聚合与跨语言同源 PostgreSQL 契约 |

### 正文与媒体

文章只提交 `content_md` 时，由 Goldmark 生成 HTML；Mermaid、可运行围栏与内容卡片保留对应语义载体。普通与可运行代码围栏均保留文件名、作者标行和原始源码，HTML 转回 Markdown 时保留空行、行尾空白与嵌套围栏。具体载体、往返边界、脚注和表格等格式规则见[编辑器存储说明](../web/src/features/editor/docs/storage.md)，不在这里维护第二份语法手册。

上传支持分片、秒传与会话续传。`clientUploadId` 用于复用同一次文件上传；取消和合并有明确的竞争结果，不能把“取消已受理”理解为“正式文件已删除”。秒传还会确认磁盘文件存在，数据库记录不能替代丢失的文件字节。

展示派生图可显式请求 `/uploads/<path>?w=920&format=webp&quality=80`：`quality` 为 1–100，此请求使用对应质量的有损 WebP，不修改上传编码或后台全局策略；未指定质量时继续使用有效策略。宽高适配只缩小、不放大原图，`thumb` 裁剪仍是独立语义；GIF 与动画 WebP 保留原字节，WebP 透明通道不丢失。

显式 WebP 质量请求的缓存身份包含派生编码契约版本，避免复用旧版忽略质量参数时生成的无损文件。图片响应保留 `ETag` 与 `public, no-cache`，条件请求可返回 304；不把可替换的素材 URL 声明为不可变缓存。

### 运行策略

下表均支持 `GET` / `PUT`；读取需 `settings:view`，写入需 `settings:update` 与 CSRF。

| 路径 | 管理内容 |
| --- | --- |
| `/admin/settings/rate-limit` | 窗口、突发、UTC 日配额与故障策略 |
| `/admin/settings/image` | 图片处理资源、WebP 编码与派生缓存 |
| `/admin/settings/upload-queue` | 浏览器后续文件的并发调度 |
| `/admin/settings/code-runner` | 沙箱启停、语言、资源和任务生命周期 |

更新携带 `expected_version`，冲突返回 409；`reset: true` 清除整组覆盖。**保存版本和当前实例有效版本是两回事**，应读取 `runtime.status`，不能只看 HTTP 200。429 保留 `Retry-After`；上传与运行器的消费端分别读取 `/uploads/policy` 和 `/code-runner/policy`，其中上传策略要求登录。

### OMP 个人用量

| 方法 | 路径 | 鉴权与用途 |
| --- | --- | --- |
| POST | `/omp-usage/batch` | Bearer PAT + `usage:write`；顶层注册，不经过 Cookie/CSRF |
| GET | `/omp-usage/summary` | Session；本人汇总 |
| GET | `/omp-usage/models` | Session；按 provider/model 聚合 |
| GET | `/omp-usage/timeseries` | Session；UTC 时间桶，缺失桶补零 |

摄取请求为 `{ "events": [...] }`，最多 200 项、512 KiB。未知字段、缺少必填字段或任意无效事件返回整批 400，不保留有效前缀；`user_id` 仅取认证身份。重复 `(user_id, client_event_id)` 返回 `duplicated`，不覆盖原事件。独立 `omp-usage` 限流默认为每用户每分钟 60 次，支持运行策略调整。

事件仅保留模型用量元数据，不接收 prompt、正文、路径、cwd 或原始 session ID。provider/model/omp_version/stop_reason 分别限 128/256/64/32 UTF-8 字节；不透明事件 ID 限 128 字节，使用字母、数字、`._:-`。Token 为非负安全整数；USD API 等价估算限 `0..1e12`，不代表实际订阅账单。duration/TTFT 为可空非负毫秒，不缺省为零；UTC occurred_at 不能超过服务器时间五分钟，无任意历史保留期限限制。

查询支持 `range=7d|30d|90d`（默认 30d），时间序列支持 `bucket=day|hour`（默认 day），拒绝 user_id 和未知参数。范围从 UTC 当天及此前 N−1 天的零点到当前时刻，私有响应禁止共享缓存。Token 总量不重复加 reasoning；缓存率分母为 input+cache_read+cache_write；吞吐均值只计非错误、已记录耗时且 duration>TTFT 的调用。

SQL、schema 与列绑定来自独立 [pkg/ompusage](pkg/ompusage/README.md)，Violet 的迁移146为其初始快照。Go 与 Rust 可执行同一 SQL，认证、路由与展示由各宿主实现；这不表示 Yggdrasil 已完成接入。扩展安装见 [OMP 用量指南](../docs/guides/omp-usage.md)。

### 站点音乐接口（Kite）

后台管理一个站点网易云账号及展示歌单。读取管理接口需 `music:view`；写入需 `music:manage` 与 CSRF。网易云 ID 使用十进制字符串，歌单曲目使用 `page` / `limit` 分页。

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/admin/music/status` | 本地配置就绪状态 |
| POST | `/admin/music/verify` | 验证 Kite 健康与服务令牌 |
| GET | `/admin/music/account` | `disconnected` / `connected` / `expired` 与账号资料 |
| POST | `/admin/music/login/qr` | 创建扫码挑战 |
| POST | `/admin/music/login/qr/{id}/check` | 检查扫码结果 |
| DELETE | `/admin/music/login/qr/{id}` | 取消挑战 |
| POST | `/admin/music/account/refresh` | 手动续期 |
| DELETE | `/admin/music/account` | 断开连接 |
| GET | `/admin/music/library/playlists` | 账号歌单 |
| GET | `/admin/music/library/search` | 搜索歌曲或歌单 |
| GET | `/admin/music/library/playlists/{id}/tracks` | 后台读取曲目 |
| GET、POST | `/admin/music/playlists` | 查询、添加展示歌单 |
| PATCH、DELETE | `/admin/music/playlists/{id}` | 启停、移除展示引用 |
| PUT | `/admin/music/playlists/order` | 提交全部展示歌单的排序 |
| GET | `/music/playback` | 公开播放模式 |
| GET | `/music/playlists` | 已启用展示歌单 |
| GET | `/music/playlists/{id}/tracks` | 已展示歌单的曲目 |
| GET | `/music/songs/{id}` | 歌曲资料 |
| GET | `/music/songs/{id}/url` | 按需解析临时播放地址 |
| GET | `/music/songs/{id}/stream` | 302 跳转到媒体源，不代理音频 |
| GET | `/music/songs/{id}/lyric` | 原文、翻译与音译歌词 |

Cookie 由 `MUSIC_CREDENTIAL_KEY` 加密保存，凭据不交给前端。账号模式的取链仅允许已启用展示歌单中的曲目；无连接或账号失效时匿名解析。播放地址不持久化，JSON 与重定向响应均不缓存。

### 实时状态接口（Nowbeam）

站点是 `nowbeam.v1` 接收端，协议状态机移植自 Nowbeam 独立接收服务，决策见 [ADR-0025](../docs/adr/0025-presence-native-receiver.md)。读取管理接口需 `presence:view`；写入需 `presence:manage` 与 CSRF。

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/presence/ingest` | 设备 WebSocket 上报：`Authorization: Bearer violet_nb_…` + 子协议 `nowbeam.v1`，拒绝任何 Origin |
| GET | `/presence` | 公开当前状态，只含租约内在线的设备；公开读取关闭时 `devices` 为空 |
| GET | `/presence/stream` | SSE，连上即推一次，之后每次变化推完整状态（`event: presence`） |
| GET、POST | `/admin/presence/devices` | 设备与连接诊断；签发凭证（明文只返回一次） |
| DELETE | `/admin/presence/devices/{id}` | 撤销凭证，立即断开并清除活动 |
| GET、PUT | `/admin/presence/settings` | 公开读取开关，默认关闭 |

快照只在 API 进程内存，服务重启即清空，因此 API 需单实例运行。反向代理要为上报端点转发 `Upgrade` / `Connection` 头，空闲超时大于 45 秒租约，见 `deploy/nginx/xunrua.top`。

扫码挑战三分钟过期、一次性消费；关闭管理弹窗时取消，确认或过期后停止轮询。退出先断开本地连接，上游退出失败仍返回明确说明。续期任务在进程启动 24 小时后首次运行，此后每 24 小时执行；登录过期转 `expired` 并切匿名播放，网络故障不冒充账号失效。

账号权益、试听判定和分页能力受上游版本影响。重复页、缺页或匿名结果不能当作完整私有音乐库；已知限制见 [Kite 接入分析](../docs/research/kite-integration.md)，配置见[部署手册](../docs/deploy/manual-deploy.md#kite-音乐服务可选)。

### 项目总览与路线图接口

`GET /projects` 批量返回路线图进度与在做事项；不分页时一并附带可用的公开 GitHub 正式发布摘要。计数不含预发布和草稿，GitHub 不可用时仍返回项目与路线图。项目写接口支持设置维护状态与文档地址，归档不撤下公开详情或路线图。

路线图按项目 slug 公开读取；写操作需 `project:update` 与 CSRF。

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/projects/by-slug/{slug}/roadmap` | 条目、关系与进度 |
| POST | `/admin/projects/{projectID}/roadmap/items` | 创建条目 |
| PUT | `/admin/projects/{projectID}/roadmap/items/{id}` | 全量编辑内容与子项清单 |
| POST | `/admin/projects/{projectID}/roadmap/items/{id}/move` | 改阶段与位置 |
| DELETE | `/admin/projects/{projectID}/roadmap/items/{id}` | 软删除 |
| POST | `/admin/projects/{projectID}/roadmap/items/{id}/restore` | 恢复条目 |
| POST | `/admin/projects/{projectID}/roadmap/relations` | 建立关系 |
| DELETE | `/admin/projects/{projectID}/roadmap/relations/{relationID}` | 删除关系 |

阶段为 `planned`、`in_progress`、`completed`；项目内编号不复用。`extends`、`fixes`、`blocks` 分别校验无环，拒绝自指和跨项目关系。软删除隐藏但保留关系，显式删除的关系不会随条目恢复而重建。

### X 原文预览与转发

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| POST | `/tweets/external/preview` | 登录用户预览 X 原文，获得发布凭证 |
| POST | `/tweets` | 携带 `external_preview_token` 发布本站转发 |
| POST | `/tweets/external/{externalId}/refresh` | 刷新共享来源 |
| DELETE | `/tweets/external/{externalId}` | 下架来源，保留本站讨论 |

刷新与下架需内置超管或 `tweet:delete-any`。来源抓取、媒体下载的白名单与代理边界由后端适配器维护，无需 X 账号凭据；反向代理须遵守来源媒体的 `Cache-Control: no-store`。字段与媒体接口见 OpenAPI。

## 数据库迁移

迁移文件位于 [migrations/](migrations/)，成对新增递增序号的 `NNN_name.up.sql` / `NNN_name.down.sql`。**已应用的文件不原地修改**。

本机 Go 环境在仓库根执行：

```bash
make migrate-version
make migrate
```

容器开发可使用同一个 CLI：

```bash
docker compose -f docker-compose.dev.yml exec -T api go run ./cmd/migrate version
docker compose -f docker-compose.dev.yml exec -T api go run ./cmd/migrate up
```

开发启动会自动迁移；生产只校验版本与 dirty 状态，不执行 SQL 或 AutoMigrate。发布流水线先运行镜像内 `/migrate up` 再启动服务。回滚前先确认业务代码与当前 schema 的兼容性，dirty 状态需核对失败 SQL 和实际数据库后处理，不能直接强制标记为最新版本。发布事务见[发布与回滚手册](../docs/deploy/release-runbook.md)。

## 测试与构建

以下 Make 命令在仓库根执行，需要本机 Go：

| 命令 | 用途 |
| --- | --- |
| `make api-test` | 运行 Go 测试 |
| `make api-lint` | golangci-lint；未安装时回退 go vet |
| `make api-build` | 编译到 `api/bin/server` |
| `make check-publications` | 校验公开来源与发布物投影 |

容器内执行测试不需要本机 Go：

```bash
docker compose -f docker-compose.dev.yml exec -T api go test ./...
```

迁移集成测试使用 `integration` 构建标签，并要求 `MIGRATE_TEST_DSN` 指向专用 PostgreSQL 测试库；未配置时会跳过，不能当作已验收数据库迁移。测试放置与编写规范见 [Go 测试指南](../docs/guides/go-testing-guide.md)。

生产镜像使用 [Dockerfile](Dockerfile)，包含服务、迁移 CLI、cwebp、ffmpeg 与数据库运维工具；自行运行裸二进制时也需准备对应功能依赖。部署命令见[根 README](../README.md#生产部署)。

## 分层与新增模块

| 位置 | 应放内容 |
| --- | --- |
| `domain` | 聚合根、值对象、业务不变量、仓储接口和领域事件 |
| `application` | 用例编排与输出 DTO；通过端口访问外部能力 |
| `infrastructure` | GORM、Redis、邮件、Kite、X 等适配器 |
| `interfaces` | HTTP 输入输出、错误翻译与路由 |
| `app` | 具体实现的构造、依赖注入与生命周期 |

领域层不依赖 HTTP、数据库实现或应用层。通用横切逻辑放在 `internal/middleware/`，不把具体业务规则塞入鉴权或限流中间件。

新增模块时，从领域与用例契约开始，再补仓储 / 外部适配、HTTP Handler 和 SQL 迁移；最后在 `app/*_container.go`、根 `Container`、路由 `Deps` 与注册入口完成装配。可参照现有 [music_container.go](internal/app/music_container.go) 与 [music_routes.go](internal/interfaces/http/routing/music_routes.go)。接口变化同步 OpenAPI，模块变化同步本 README；不另建一套旧式 handler/service/repository 分层。

## Go 注释

注释说明调用方看不出的契约，例如零值含义、业务不变量和必须释放的资源。导出 API 的 godoc 写给调用方；不要翻译签名、给短函数加步骤标签，或把设计沿革写进源码。设计取舍放 PR 或 ADR；每个包的 `// Package …` 说明只放在一个文件。

| 字段归属 | 什么时候写注释 |
| --- | --- |
| `internal/domain/` 的实体与值对象 | 每个命名字段上方写 `// fieldName 中文说明`；嵌入字段豁免。容易混淆时写明不变量或与相邻字段的区别，见 [User](internal/domain/user/entity.go)。改到已有领域实体或值对象文件时也补齐。 |
| application 导出的 DTO、Input、Output，以及 HTTP Request、Response | 只补名字、类型和 tag 没说清的语义：零值、单位或格式、枚举、引用关系、计算口径、PATCH 是否保留原值。例如 `CanonicalURL *string // nil 表示原创，非空为转载来源`。 |
| GORM 持久化模型、单依赖容器、函数内临时行结构 | 不逐字段复述列名、构造参数或局部变量。带 `jsonschema` 描述的 DTO、带 `validate` 的未导出请求结构也不重复已声明的规则。 |

简单约束可写在行尾，多个条件写在字段上方。重构时同步更新失效的注释；除上述领域字段要求外，只清理本次改动涉及的注释，不单独开 PR 扫存量。

## 项目结构

```text
api/
├── cmd/                  server、migrate、resume-renderer、export-openapi、check-publications
├── config/               配置加载与校验
├── config.yaml           配置键与非敏感默认值
├── migrations/           SQL 迁移
└── internal/
    ├── domain/           领域模型与端口
    ├── application/      用例编排
    ├── infrastructure/   持久化与外部适配
    ├── interfaces/http/  Handler、路由与响应
    ├── app/              装配与启动
    ├── middleware/       通用 HTTP 中间件
    ├── job/              后台任务
    ├── migrate/          迁移执行与状态检查
    └── openapi/          接口描述
```

## 相关文档

- [项目总览](../README.md)
- [前端开发](../web/README.md)
- [领域术语](../CONTEXT.md)
- [架构决策](../docs/adr/)
- [贡献指南](../CONTRIBUTING.md)
