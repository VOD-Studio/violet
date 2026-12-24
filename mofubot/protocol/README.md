# 接入协议 v1

网站通过 HTTP 接入 MofuBot，全部请求由网站发起，网站不需要新开公网端口。字段的完整定义见 [`protocol.go`](protocol.go)。

## 认证与错误

每个请求带上站点密钥：`Authorization: Bearer mofu_sk_…`。密钥只能放在网站服务端。

请求与响应都是 JSON。失败时返回非 2xx 状态码和以下正文：

```json
{ "error": { "code": "invalid_request", "message": "…" } }
```

网站应忽略不认识的字段和事件类型。主版本不同时登记会失败。

## 连接流程

1. `PUT /v1/site` 登记网站信息，返回 `site_id`。
2. `PUT /v1/site/functions` 登记功能，整体替换旧清单。
3. `POST /v1/site/documents/manifest` 核对内容，再用 `PUT /v1/site/documents` 推送返回的 `missing`。
4. 循环调用 `POST /v1/site/events` 领取事件。请求失败时退避重试，并从第 1 步重新开始。

## 登记网站

`PUT /v1/site`

```json
{
  "protocol_version": 1,
  "name": "半亩植物店",
  "url": "https://plants.example",
  "origins": ["https://plants.example"],
  "identity_keys": [{ "id": "k1", "public_key": "<32 字节 Ed25519 公钥的 base64>" }]
}
```

`origins` 决定哪些页面可以嵌入聊天窗口。`identity_keys` 只含公钥，用于校验网站签发的用户身份。

## 内容

推送的内容会被当作对所有人公开。草稿、订单、私信等数据不要推送，改为登记查询功能。

| 接口 | 作用 |
| --- | --- |
| `PUT /v1/site/documents` | 新增或覆盖，每次最多 100 份 |
| `POST /v1/site/documents/delete` | 按 `ids` 删除，不存在的会忽略 |
| `POST /v1/site/documents/manifest` | 提交全部公开内容的 `id` 与 `revision`，返回需要重新推送的 `missing`，并删除清单之外的内容 |

`url` 是内容所在页面，可以写完整地址，也可以写以 `/` 开头的站内路径。

`revision` 在内容变化时必须变化，可以用更新时间或内容哈希。清单为空会删除全部内容，必须同时设置 `allow_empty: true`。

内容发布、修改或下架时立即推送，另外每天核对一次清单，补上遗漏的变更。

### 版本更新

网站有更新日志时，可以把已经上线的版本登记给 MofuBot。有人问起网站更新了什么时，它会照着回答：

```json
{
  "releases": [
    {
      "version": "1.2.0",
      "published_at": "2026-01-01T00:00:00Z",
      "url": "/changelog",
      "sections": [{ "title": "新增", "changes": ["可以按光照筛选植物"] }]
    }
  ]
}
```

`PUT /v1/site/releases` 整体替换旧的，最多 50 个版本，每个版本 1-200 条变化，每条最多 500 字。

- 只登记已经上线的版本。还在部署的先不要提交，否则会提前说出去。
- `published_at` 决定先后，最新的排在前面。
- 文字可能原样发到群里，不要带 Markdown、提交编号和内部信息。

## 功能

```json
{
  "name": "place_order",
  "title": "下单",
  "description": "为当前用户下单并扣减库存",
  "parameters": { "type": "object", "properties": { "sku": { "type": "string" } }, "required": ["sku"] },
  "risk": "confirm",
  "target": "server"
}
```

| `risk` | 含义 |
| --- | --- |
| `read` | 只读，直接执行 |
| `write` | 会修改数据但影响有限，执行后告知用户。本轮读过别人写的内容（文章、评论、网页等）时，MofuBot 会先请用户同意 |
| `confirm` | 网站必须先取得用户本人确认 |

`target` 为 `server` 时由网站服务端执行；为 `page` 时由聊天窗口所在页面执行，适合跳转、播放等操作。`public: true` 允许未登录访客使用，只能用于 `read` 或页面功能。`admin: true` 的功能只提供给身份中 `admin` 为真的用户，它只影响可见范围，不代替权限校验。

### 以 MofuBot 的账号发布

`own: true` 的功能以 MofuBot 自己的账号执行，例如发布它的动态、日记和文章，`risk` 必须为 `write`。MofuBot 在自己写日记、发动态时调用，网站管理员也可以在对话中要求它发布，其他用户不能。

这类调用没有 `identity`，`own` 为真，`images` 是它为这次发布画的图（data URL）。网站应检查这个账号是否仍然可用，并让结果带上新内容的地址。`keywords` 含“日记”或“动态”的功能会优先用于对应的场合。

不要登记修改密码、读取密钥、恢复数据库这类功能。

## 用户身份

网站为当前登录用户签发 EdDSA（Ed25519）JWT，交给页面中的聊天窗口：

- 头部：`{"alg":"EdDSA","typ":"JWT","kid":"k1"}`
- 载荷：`aud` 固定为 `mofubot`，另含 `sub`、`name`、`jti`、`iat`、`exp`，可选 `avatar`、`admin`
- 有效期最长 15 分钟

MofuBot 用公钥校验，并在调用时把令牌原样交还网站。网站必须重新校验签名和有效期，再按 `sub` 或 `jti` 找到用户，用自己的权限规则决定是否执行。

用户退出登录、修改密码或被停用后，网站除了让 `jti` 在本站失效，还应调用 `POST /v1/site/identities/revoke`，正文 `{"token_ids": ["<jti>"]}`，每次最多 1000 个。MofuBot 会立即拒绝这些令牌；不调用时，它们在过期前仍可读取该用户的对话。

## 事件与调用

`POST /v1/site/events`，正文 `{"wait_seconds": 25, "max": 10}`。没有事件时服务端最多等待 30 秒再返回空列表。

```json
{
  "events": [
    {
      "type": "call",
      "call": {
        "id": "call_1",
        "function": "place_order",
        "arguments": { "sku": "snake" },
        "identity": "<用户身份令牌，访客为空>",
        "expires_at": "2026-01-01T00:01:00Z"
      }
    }
  ]
}
```

每个事件只投递一次。执行后把结果提交到 `POST /v1/site/calls/{id}/result`：

```json
{ "status": "ok", "content": { "order_id": "42" } }
```

```json
{ "status": "error", "error": { "code": "out_of_stock", "message": "库存不足" } }
```

`content` 会交给模型阅读，不要包含当前用户无权查看的数据。其中名为 `url`、`link`、`href` 或以 `_url` 结尾的字段可以写站内路径，MofuBot 会按网站地址补成完整链接。

## 用户确认

`risk` 为 `confirm` 的功能分两步完成：

1. 网站收到调用后保存参数但不执行，返回 `confirmation_required` 和确认内容。
2. 聊天窗口显示确认卡片，用户点击后由页面直接请求网站，请求带网站自己的登录状态。网站执行保存下来的那份参数，再对同一个调用提交 `ok`、`error` 或 `rejected`。

```json
{
  "status": "confirmation_required",
  "confirmation": {
    "id": "c1",
    "title": "确认下单",
    "details": [{ "label": "合计", "value": "¥59" }],
    "expires_at": "2026-01-01T00:05:00Z"
  }
}
```

确认必须绑定用户和参数，只能使用一次。用户的同意不经过 MofuBot，因此 MofuBot 无法伪造确认。

聊天室里的代办没有聊天窗口，流程见[在聊天室里代办](#在聊天室里代办)。

## 站内聊天

`POST /v1/site/chat` 把聊天室里的一条消息交给 MofuBot，返回 409 `chat_disabled` 表示该站点没有启用。

```json
{
  "room": { "id": "r1", "name": "闲聊" },
  "message": {
    "id": "m1",
    "sender": { "id": "42", "name": "小明" },
    "text": "@Mofu 虎尾兰能放暗处吗",
    "mentioned": true,
    "sent_at": "2026-01-01T00:00:00Z"
  }
}
```

- 只转交 MofuBot 是成员的聊天室。没有 @ 它的消息也要转交，它才能理解前文和主动接话；是否旁听、多积极由后台按聊天室设置。
- `room.id` 不能以 `platform:` 开头，它用于[其他聊天平台](../docs/platforms.md)。
- `sender.id` 使用与身份令牌 `sub` 相同的用户编号，这样用户在私聊里发送 `/bind` 时，MofuBot 才知道是谁。
- 自动账号的消息标记 `sender.automated`，MofuBot 自己发出的消息标记 `sender.self`，两者都要转交，但不会触发回复。
- `reply_to` 填被回复消息的 `id`。回复 MofuBot 的消息等同于叫它。同时把被回复的内容放进 `quote`：`{ "name": "小红", "text": "明天停水" }`，那是 MofuBot 说的就加上 `"self": true`。被回复的消息可能早于 MofuBot 入群，没有 `quote` 它就不知道对方指着什么说话。
- 消息被修改时用相同的 `id` 再提交一次，只更新内容，不会再次回复。被删除时提交 `"deleted": true`。
- 图片用 data URL 放进 `images`。
- 转发的内容放进 `forward`：`[{ "name": "小红", "text": "明天停水" }]`，按时间排列，最多 100 条，可以带 `images`，也可以再嵌套 `forward`。发言者自己附带的话仍放在 `text`。
- 网站管理员的消息标记 `sender.admin`，只有他们能让 MofuBot 用自己的账号发布内容。
- 帖子、动态下的评论区也可以接入：`room.comments` 设为真，正文作为第一条消息转交，之后只转交叫到 MofuBot 的评论。它每次只回一条，`reply_to` 是被回复的评论或正文。

### 命令提示

以 `/` 开头的消息可能是命令，不经过模型直接执行。`POST /v1/site/chat/commands` 列出一个聊天室里现在能用的命令，网站可以在成员输入 `/` 时提示：

```json
{ "room": { "id": "r1" }, "admin": false }
```

```json
{
  "commands": [
    { "name": "quiet", "aliases": ["安静"], "description": "让我安静一会儿，后面可以写分钟数", "requires_mention": true },
    { "name": "draw", "aliases": ["抽签"], "description": "抽今天的签", "source": "百宝箱" }
  ]
}
```

- `source` 是提供它的插件，MofuBot 自己的命令没有。`requires_mention` 为真的要同时 @ MofuBot 才执行，私聊里不需要。
- `admin` 填发问的人是不是网站管理员，为真时也列出只给管理员的命令，并带上 `"admin": true`。
- 执行时照常转交消息，不需要额外处理。评论区里没有命令。
- 结果随插件的安装、启用和使用范围变化，最多缓存一两分钟。旧版本的 MofuBot 返回 404，当作没有命令即可。

### 接收发言

MofuBot 发言时，网站收到 `type` 为 `chat` 的事件，以自动账号的身份发出：

```json
{ "type": "chat", "chat": { "id": "chat_1", "room_id": "r1", "text": "<@42> 可以，它耐阴", "reply_to": "m1" } }
```

`text` 中的 `<@用户 ID>` 表示 @ 对方。`typing` 为真时只表示正在输入。`sticker` 是要发送的表情图片，`image` 是 MofuBot 生成的图片，两者都是 data URL，单独成一条消息；生成的图片可能有数 MB，不能发图的场景会忽略它。发送前由网站检查 MofuBot 是否仍在该聊天室。

登记网站时写明 `"voice": true` 后，MofuBot 可能发出语音：`voice` 是音频的 data URL（wav 或 mp3），`text` 是它说的内容，适合作为文字说明显示。用户发的语音也可以放进 `message.voice` 转交，最大 10 MB，MofuBot 会写成文字再理解。

歌曲、帖子等内容可以用网站自己的卡片分享。登记网站时在 `cards` 里写明种类和编号的来源：

```json
{ "cards": [{ "type": "song", "title": "歌曲", "description": "id 是 search_songs 返回的 id" }] }
```

MofuBot 分享时发出 `"card": { "type": "song", "id": "186016" }`，单独成一条消息，由网站换成对应的卡片。

网站的文字里能显示表情时，可以把写法登记给 MofuBot，它会像群友一样偶尔用在句子里：

```json
{ "emojis": ["[doge]", "[笑哭]"] }
```

最多 1000 个，每个不超过 100 字节且不含空白，常用的排在前面。只登记所有人都能使用的表情，不要包含用户私有的。网站使用 `[名字]` 这种写法时，MofuBot 会去掉没有登记过的名字。

换了人设后，网站会收到 `type` 为 `profile` 的事件，把聊天账号的名字和头像一起换掉：

```json
{ "type": "profile", "profile": { "name": "团子", "avatar": "data:image/png;base64,…" } }
```

`avatar` 是 data URL 或 https 地址，人设没有头像时省略，这时保留原来的头像就好。管理员可以在 MofuBot 后台关掉它。没有处理这个事件的网站不受影响，只是账号仍叫原来的名字。

### 展示回答过程

登记网站时写明 `"chat_process": true` 后，有人叫 MofuBot 时，网站能看到它想了什么、查了什么，长回答会边写边显示。这样的 `chat` 事件带有 `process`：

```json
{
  "id": "chat_1",
  "room_id": "r1",
  "reply_to": "m1",
  "text": "",
  "process": {
    "state": "working",
    "steps": [
      { "id": "think-1", "kind": "think", "text": "先查一下可靠的说法", "status": "ok", "ms": 2300 },
      {
        "id": "c1",
        "kind": "tool",
        "title": "联网检索",
        "icon": "web",
        "detail": "虎尾兰 光照",
        "status": "running",
        "sources": [{ "title": "虎尾兰养护", "url": "https://plants.example/snake" }]
      }
    ]
  }
}
```

- 同一个 `id` 会多次送达，每次都是到那时为止的完整内容，用它替换上一次的，不要当成新消息。最多约 0.8 秒一次。
- `state` 依次是 `working`（还没开始写）、`writing`（正在写，`text` 是已经写出的部分）、`done`（写完了）；出错或决定不说时是 `stopped`。`done` 和 `stopped` 之后不再更新。
- `done` 时 `text` 可能为空，图片、语音等随后作为单独的消息发出。回答分成几条时，第一条写在这里，其余照常另发。
- 步骤的 `kind` 是 `think`（思考，内容在 `text`）或 `tool`（使用功能，`detail` 是检索词、网址等对象）。`status` 是 `running`、`ok`、`error`、`rejected`、`unknown` 或 `stopped`，将来可能增加，不认识的当作没有成功。
- `icon` 是适合这一步的图标：`search` 查站内内容、`web` 联网、`read` 阅读、`memory` 记忆、`chat` 聊天记录、`file` 文件、`list` 清单、`time` 提醒、`usage` 用量、`image` 图片、`music` 唱歌、`voice` 语音、`write` 发布或修改、`agent` 分头去做或交给别的智能体、`tool` 其他功能。将来可能增加，不认识的当作 `tool`；思考没有 `icon`。
- `tasks` 是这一步分给几个助手同时去做的事，例如 `[{ "title": "查光照", "status": "running", "note": "联网检索：虎尾兰 光照" }]`。`status` 的取值与步骤相同，`note` 是正在做的，在思考或已经结束时省略，`ms` 是用时。
- 来源网站的图标用 `GET /v1/icons/{域名}` 取，不需要凭据，可以直接写在图片地址里，例如 `https://mofubot.example/v1/icons/plants.example`。只有回答里出现过的网站才有，没有时返回 404，网站自己准备替代的样子。由 MofuBot 去取，读者的浏览器不用连接那些网站。
- `text`、`detail`、`tasks` 和 `sources` 来自模型与网页，不可信：按纯文本显示，只打开 http 和 https 的网址。
- 管理员可以在 MofuBot 后台选择只给步骤，或都不给；此时 `steps` 里没有思考，或收不到 `process`。只给步骤时仍然会发一条 `working`，`steps` 可能一直是空的。

转交消息给 MofuBot 时只交写完的内容，不要转交中途的更新。

### 在聊天室里代办

登记网站时写明 `"chat_actions": true` 后，有人叫 MofuBot 替他办事时，网站会收到带 `asker` 的调用：

```json
{ "id": "call_2", "function": "place_order", "arguments": { "sku": "snake" }, "asker": { "room_id": "r1", "message_id": "m1" } }
```

聊天室里没有用户身份令牌，`asker` 只说明是哪条消息提出的。网站收到后：

1. 自己查出这条消息是谁发的，确认他仍在聊天室、可以使用这项功能。不要相信 MofuBot 对用户的描述。
2. 保存参数，在聊天室里发出只有他能操作的确认入口，例如卡片或链接，再返回 `confirmation_required`。不论 `risk` 是什么都要确认，因为聊天内容可能夹带别人的指令。
3. 他同意后，用他自己的登录状态执行，结果直接显示给他。
4. 把结果提交到 `POST /v1/site/calls/{id}/result`，`id` 是原来那次调用的编号：执行后为 `ok` 或 `error`，他不同意时为 `rejected`。MofuBot 会回到聊天室告诉他办得怎么样；不提交的话，它不知道对方已经同意，可能又提出一次。

`content` 会在聊天室里说出来，只放所有人都能看的内容；涉及个人资料时留空，MofuBot 只会说已经办好。每张卡片只能提交一次结果，在卡片过期之前都可以提交。

只读功能不会以这种方式调用：结果会被念到聊天室里，别人也能看到。评论区不支持代办。

### 点歌

登记网站时写明 `"songs": true` 后，有人点了 MofuBot 不会的歌，网站会收到 `type` 为 `song` 的事件：

```json
{
  "type": "song",
  "song": { "id": "song_1", "title": "晴天", "artist": "某歌手", "version": "抖音版", "expires_at": "2026-01-01T00:01:00Z" }
}
```

`artist` 和 `version` 在对方说了的时候才有。找到后把原曲提交到 `POST /v1/site/songs/{id}/result`：

```json
{ "title": "晴天", "version": "抖音版", "audio": "data:audio/mpeg;base64,…" }
```

没有这首歌时提交 `{ "error": { "code": "not_found", "message": "没有这首歌" } }`，MofuBot 会马上告诉对方；到 `expires_at` 还没有结果时也当作没有。

- `title` 和 `version` 写网站自己的叫法，它们会显示在聊天室和后台里。
- `audio` 是完整的歌，支持 mp3、wav、flac 和 ogg，最大 20 MB。不要提供试听片段。
- 只提供网站有权这样使用的歌。原曲只用来做这一次翻唱，做好后就删除。

MofuBot 把副歌换成人设的声音，录好后（通常几分钟到十几分钟）作为语音发到点歌的聊天室，之后再点直接发。只有部署了翻唱服务才会向网站要歌。使用 SDK 时设置 `OnSong`（TypeScript 是 `onSong`）即可，`songs` 会自动登记。

## 检查接入结果

网站连接后运行 `mofubot check <站点名称>`。它会检查登记信息和内容，试调用没有必填参数的公开功能，并确认需要登录的功能会拒绝访客。它不会以任何用户的身份执行操作。
