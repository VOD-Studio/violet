# MofuBot

住进你网站里的智能助手。它了解网站公开的内容，按当前用户的权限替他办事，有自己的人设和表情包。

网站主动接入 MofuBot，MofuBot 不抓取网站，也不为任何网站写专用代码。没有推送的内容它不知道，没有登记的功能它用不了。

已经可以：回答站内问题并附上出处、调用网站登记的功能、让用户在页面上确认重要操作、按人设说话、在后台更换模型、用插件增加能力、记住登录用户说过的事、在合适的时候发表情、在网站的聊天室里聊天、联网检索与读取网页、使用 MCP 服务、按时提醒、用自己的账号写日记。

## 试一下

需要 Go 1.26+、Node.js 22.18+ 和 pnpm。

```bash
make deps build
./bin/mofubot site add plants          # 输出站点密钥，只显示一次
./bin/mofubot serve                    # 默认监听 :8787，数据保存在 ./data
```

打开 `http://localhost:8787/admin/`，用 `data/admin-token` 里的凭据进入，在“模型”中添加来源和模型，并把模型分配给“对话”。

另开一个终端运行示例网站，再检查它是否正确接入：

```bash
MOFUBOT_SITE_KEY=<站点密钥> make example
./bin/mofubot check plants
```

## 接入自己的网站

Go：

```go
bot, err := mofubot.New(mofubot.Options{
	Endpoint: "http://mofubot:8787", SiteKey: os.Getenv("MOFUBOT_SITE_KEY"),
	Site:        protocol.Hello{Name: "我的网站", URL: "https://example.com", Origins: []string{"https://example.com"}},
	IdentityKey: privateKey, // Ed25519 私钥，留在网站
	Source:      articles,   // 提供公开内容的清单与正文
})
err = bot.Handle(protocol.Function{
	Name: "my_orders", Title: "我的订单", Description: "列出当前用户的订单", Risk: protocol.RiskRead,
}, func(ctx context.Context, caller mofubot.Caller, args json.RawMessage) (any, error) {
	return orders.ListFor(ctx, caller.User.Subject)
})
go bot.Run(ctx)
```

Node.js：

```ts
const bot = new MofuBot({ endpoint, siteKey, identityKey, site, source });
bot.handle(
  { name: "my_orders", title: "我的订单", description: "列出当前用户的订单", risk: "read" },
  (_args, { user }) => orders.listFor(user!.sub),
);
await bot.run(signal);
```

其他语言直接按[接入协议](protocol/README.md)发 HTTP 请求即可，全部请求都由网站发起。

### 嵌入聊天窗口

窗口默认关闭，在后台“网站 → 设置”里勾选“在网站上显示聊天窗口”后出现。在页面末尾加上脚本，`data-site` 在后台的网站设置里可以找到：

```html
<script src="https://bot.example.com/widget.js" data-site="<站点 ID>" defer></script>
<script>
  addEventListener("mofubot:ready", ({ detail: bot }) => {
    // 返回网站签发的身份令牌，访客返回空值
    bot.identity(async () => (await fetch("/mofubot/identity")).text());
    // 用户点下确认后，直接请求网站自己的接口
    bot.confirm((id, approve) => submitDecision(id, approve));
    // 实现登记为 page 的功能
    bot.on("open_page", ({ path }) => location.assign(path));
  });
</script>
```

用户登录或退出后调用 `bot.refresh()`。单页应用可以用 `bot.navigate((url) => …)` 接管站内链接。窗口样式隔离在 Shadow DOM 中，用 `--mofubot-accent`、`--mofubot-bg`、`--mofubot-bottom` 等 CSS 变量调整。加上 `data-launcher="none"` 可以隐藏按钮，改用 `bot.open()` 打开。

## 模型

在后台添加一个来源并填好密钥，MofuBot 会列出它提供的模型，逐类试用后分配给对话、图片理解、文本向量和生成图片。对话、看图和文本向量各用一次很短的真实请求验证；生成图片按张收费，只按来源的说明判断，不会试画。之后每天检查一次还缺少的能力，来源新增了合适的模型会自动用上。

自己指定过的分配不会再被自动修改。每类任务可以排列多个模型，前一个失败时换下一个。来源没有某类模型时，后台会说明缺少什么，再添加一个来源即可。

内置三种接口：OpenAI 兼容、Anthropic 和 Gemini。大多数服务与本地模型都提供 OpenAI 兼容接口，填写地址即可。要支持新的接口，实现 `llm.Provider` 并调用 `llm.Register`，后台会自动出现这个种类。

各家特有的参数写在模型的“附加参数”里，会原样合并进请求体。

### 看图与画图

聊天室里的图片会直接交给能看图的对话模型；对话模型不能看图时，由“图片理解”的模型先写成文字。即使当时没有理会，之后有人指着图提问也看得到最近几张。

有生成图片的模型时，登录用户和聊天室成员可以直接让它画图，每个网站每天默认最多 30 张，在“网站 → 设置”里调整。聊天窗口里的访客不能画图。

## 人设

内置大肥鱼、小橘、团子、阿澈、知夏、阿乐、墨叔和默认的 Mofu，在“网站 → 设置”里直接选用。想改动时在“人设”页复制一份再编辑，也可以从头写。

## 长期记忆

登录用户说过的重要的事会整理成记忆，以后聊到相关话题时想起来。记忆按网站和用户隔离，访客没有长期记忆。用户可以在聊天窗口的“记住的事”里查看、删除或关闭，也可以直接说“忘掉这件事”。网站设置里可以整体关闭。

## 表情包

自带一套 24 张的简笔“大肥鱼”，启动后就能用；图是为本项目画的，与代码使用相同的许可证，有其他合适的表情时让位。不想要的在后台删除或拒绝，重启不会恢复。

### 在线套组

`MOFUBOT_STICKER_KIT` 或后台“表情包 → 在线套组”可以指定一个 `sticker-kit/1` 套组，MofuBot 从作者的网站下载全部表情和用途说明，每天检查更新，并在聊天窗口的表情下方显示作者。作者撤下的表情会一起移除。两个角色互动的和嘲讽对方的表情先进入待审核。

[大肥鱼原版表情](https://github.com/Loping151/dsh-nekowhale-stickers)就是这样的套组，地址是 `https://kiriyuki.com/meme/kit/nekowhale.json`。作者是 B 站[可以叫我云大人/雾雪](https://space.bilibili.com/103739)（[kiriyuki.com](https://kiriyuki.com)），形象基于 [ZipZipPipe](https://space.bilibili.com/4168597) 与[上善无形](https://space.bilibili.com/4456176)的设计。作者允许保留署名和网址的非商业分享，**商业网站不能使用**，所以没有默认启用，图片也不在本仓库里。

### 自己的表情

在后台“表情包”页可以上传自己的图片，一次能选多张。配置了能看图的模型时会自动识别画面和情绪，通过审核的表情才会发送。发送频率由人设里的概率决定，半小时内不重复同一张。

## 聊天室

网站把聊天室的消息转交过来后，MofuBot 像群友一样参与聊天，不用每次都 @ 它：

- 被 @、被叫名字、有人回复它的消息时，带着前文回答。
- 平时旁听。群里的话告一段落时，按“积极程度”决定看不看，看过之后由模型判断是接话、再等等还是不说。
- 开口之后的几分钟内持续参与，对方接话不用再点名；没人接它的话就退回旁听。
- 群里安静几分钟后，再看一次还没看过的消息，免得冷落别人。

没有被 @ 时，和同一个人连续聊 8 个来回后会休息，避免两个网站的机器人互相聊个不停。在后台“网站 → 聊天室”里可以关掉某个群的旁听，或调整积极程度、时段、屏蔽词和打字停顿。聊天室里只使用公开内容，不读取任何人的记忆。

在聊天室里 @ 它并发送 `/安静 30` 可以让它安静 30 分钟，`/醒醒` 提前恢复。

对某个聊天室开启“学习说法”后，它会从新消息里总结大家的说话习惯和圈内词语。学到的内容不含名字、链接和号码，默认审核后才使用；私聊和评论区不会学习。

## 日记与动态

网站登记了以 MofuBot 账号发布的功能后，它每天晚上写一篇日记，写什么由人设、心情和网站的新内容决定，有画图模型时可以自己配图。还可以让它白天随手发几条动态，默认不发。时间、发到哪里和写过的内容在后台“网站 → 日记”里查看和调整，也可以让它立即写一篇。

日记所有人都能看到，因此材料只有公开内容、公开评论，以及聊天的数量和它的心情，不含聊天室里说过的话。每次安排只发布一次，网站拒绝时最多再试两次，错过三小时后不再补写。

网站管理员可以在聊天室或聊天窗口里直接让它发布内容，其他人不行。

## 提醒

登录用户可以在对话里让它按时提醒，例如“明早九点提醒我交周报”，也可以每天、每个工作日或每周重复。到时间后提醒写进原来的对话，窗口入口出现红点。用户打开网站时才会看到，不会发送邮件或系统通知。时间按网站设置里的时区计算。

## 联网与 MCP

在后台“连接”页设置。联网检索和读取网页默认启用，MCP 服务需要自己添加：

- 联网检索默认使用 Exa 公开的检索接口，不需要密钥，检索词会发送给 Exa；它不可用时改发给 Tavily。免费额度有限，用量大时可以填写 Exa 的密钥，或换成博查、Tavily、Brave Search 和自己部署的 SearXNG。
- 读取网页只能打开公开网站，并且只能是用户给出的、检索到的或已读网页里出现过的地址，避免网页里的指令把对话内容拼进地址带走。
- MCP 服务支持 HTTP 地址和在服务器上启动的程序。没有声明只读的工具每次都要用户同意。

每项都可以限定给所有人、登录用户或网站管理员，以及用于哪些网站。读过外部内容（包括插件返回的内容）之后，本轮中会修改数据的网站功能也要用户同意才会执行。

## 插件

插件可以增加工具、命令、钩子和模型来源，在后台“插件”页上传 zip 安装。它们是独立进程，崩溃不影响主服务，停用后能力立即消失。会产生改动的插件工具每次都要用户同意。编写方法见 [sdk/plugin](sdk/plugin/README.md)。

插件能读取 MofuBot 的数据，只安装你信任的。

## 配置

| 环境变量 | 说明 |
| --- | --- |
| `MOFUBOT_ADDR` | 监听地址，默认 `:8787` |
| `MOFUBOT_DATA_DIR` | 数据目录，默认 `data`，镜像内为 `/data` |
| `MOFUBOT_ADMIN_TOKEN` | 后台凭据，至少 16 个字符；留空时生成并写入数据目录的 `admin-token` |
| `MOFUBOT_SECRET_KEY` | 加密第三方密钥用的 64 位十六进制字符；留空时生成并写入 `secret-key` |
| `MOFUBOT_STICKER_KIT` | 默认使用的在线表情套组，留空时只用自带的和上传的 |
| `MOFUBOT_SITES` | 预先约定的站点密钥，格式 `名称=密钥`，多个用逗号分隔 |
| `MOFUBOT_TRUST_PROXY` | 设为 `1` 时采用反向代理写入的客户端地址，只在服务不能被直接访问时开启 |

### 从网站后台直接登录

网站的服务端持有 `MOFUBOT_ADMIN_TOKEN` 时，可以把已登录的管理员直接带进 MofuBot 后台，凭据不会经过浏览器：

1. 服务端确认当前用户有权管理后，用凭据请求 `POST /v1/admin/logins`，得到 1 分钟内有效的一次性 `code`。
2. 让浏览器打开 `<MofuBot 地址>/admin/#login=<code>`，后台用它换取 8 小时的会话。

进入后台的人可以管理全部接入网站，只给最高权限的管理员开放。

## 维护

- **排查回答**：在网站的“回答过程”页开启记录后，可以看到每次回答用了哪些模型与工具、返回了什么、花了多少时间和费用。记录含有用户的问题，默认关闭，保留 7 天。
- **日志**：“维护”页显示最近 500 行运行日志，完整日志在标准错误输出。
- **备份**：“维护”页下载全部数据与插件。恢复时停止服务，删除数据目录里的 `mofubot.db*`，再把备份解压进去。备份不含 `secret-key`，需要单独保存；它丢失后，已保存的第三方密钥无法解密。

## 开发

`make help` 查看全部命令，`make ci` 运行完整检查，`make standalone` 验证本目录能脱离当前仓库构建。目录职责与约束见 [AGENTS.md](AGENTS.md)。
