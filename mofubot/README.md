# MofuBot

住进你网站里的智能助手。它了解网站公开的内容，按当前用户的权限替他办事，有自己的人设和表情包。

网站主动接入 MofuBot，MofuBot 不抓取网站，也不为任何网站写专用代码。没有推送的内容它不知道，没有登记的功能它用不了。

> 开发中。接入协议、两种语言的 SDK 和示例网站可用；对话、人设、表情包与记忆正在实现。

## 试一下

需要 Go 1.26+、Node.js 22.18+ 和 pnpm。

```bash
make deps build
./bin/mofubot site add plants          # 输出站点密钥，只显示一次
./bin/mofubot serve                    # 默认监听 :8787，数据保存在 ./data
```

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

## 配置

| 环境变量 | 说明 |
| --- | --- |
| `MOFUBOT_ADDR` | 监听地址，默认 `:8787` |
| `MOFUBOT_DATA_DIR` | 数据目录，默认 `data`，镜像内为 `/data` |
| `MOFUBOT_ADMIN_TOKEN` | 后台凭据，至少 16 个字符；留空时生成并写入数据目录的 `admin-token` |
| `MOFUBOT_SECRET_KEY` | 加密第三方密钥用的 64 位十六进制字符；留空时生成并写入 `secret-key` |
| `MOFUBOT_SITES` | 预先约定的站点密钥，格式 `名称=密钥`，多个用逗号分隔 |

`secret-key` 丢失后，已保存的第三方密钥无法解密，备份时要和数据库放在一起。

## 开发

`make help` 查看全部命令，`make ci` 运行完整检查，`make standalone` 验证本目录能脱离当前仓库构建。目录职责与约束见 [AGENTS.md](AGENTS.md)。
