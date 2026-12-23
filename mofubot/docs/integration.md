# 接入网站

网站主动连接 MofuBot，全部请求都由网站发起，因此网站不用对外开放新的接口。没有推送的内容它不知道，没有登记的功能它用不了。

先在后台“网站”页填写名称，生成密钥，再把密钥放进网站服务端的配置；命令行 `mofubot site add <名称>` 效果相同。密钥只显示一次。

## 用 SDK 接入

Node.js：

```ts
const bot = new MofuBot({ endpoint, siteKey, identityKey, site, source });
bot.handle(
  { name: "my_orders", title: "我的订单", description: "列出当前用户的订单", risk: "read" },
  (_args, { user }) => orders.listFor(user!.sub),
);
await bot.run(signal);
```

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

其他语言直接按[接入协议](../protocol/README.md)发 HTTP 请求即可。接好后运行 `./bin/mofubot check <名称>` 检查是否符合协议。

- **内容**：推送的内容视为对所有人公开。只有部分人能看的数据不要推送，登记成功能，由网站按当前用户的权限返回。
- **功能**：网站在执行时校验权限。会修改数据的功能先请本人确认，确认结果由页面直接交给网站，MofuBot 不能代替用户同意。
- **身份**：网站用自己的私钥签发身份令牌，MofuBot 只持有公钥，不能伪造用户。

## 嵌入聊天窗口

窗口默认关闭，在后台“网站 → 设置”里打开“在网站上显示”后出现。同一页可以复制带有站点 ID 的嵌入代码，放在页面末尾：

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

用户登录或退出后调用 `bot.refresh()`。单页应用可以用 `bot.navigate((url) => …)` 接管站内链接。加上 `data-launcher="none"` 可以隐藏按钮，改用 `bot.open()` 打开。

窗口的颜色和位置在后台设置，浅色和深色的底色都由这一个颜色推算。默认跟随系统的深色模式，也可以用 `bot.theme("light" | "dark" | "auto")` 指定。样式隔离在 Shadow DOM 里，需要细调时在页面上给 `mofubot-widget` 设置这些变量：

| 变量 | 作用 |
| --- | --- |
| `--mofubot-accent` | 主题色，优先于后台里选的颜色 |
| `--mofubot-bg`、`--mofubot-surface` | 窗口底色；气泡和卡片的底色 |
| `--mofubot-text`、`--mofubot-muted` | 文字与次要文字的颜色 |
| `--mofubot-font`、`--mofubot-radius` | 字体；窗口圆角 |
| `--mofubot-side`、`--mofubot-bottom`、`--mofubot-z` | 离侧边和底部的距离；层级 |

## 补充资料

网站上没有、但希望它知道的内容，例如常见问题和活动说明，可以在后台“网站 → 内容检索”里添加，或导入 UTF-8 的文本与 Markdown 文件。它们和网站推送的内容一起检索，对所有访客公开，网站推送和核对清单时不会改动它们。填写出处后，回答会附上链接。
