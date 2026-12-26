# MofuBot 作为独立服务，由网站主动接入

Status: accepted（2026-12-23）。2026-12-26 已拆成[独立仓库](https://github.com/VOD-Studio/MofuBot)，下文的 `mofubot/` 指拆分前的位置。

现有聊天 Bot 只是外部程序的接入口，不了解站内内容，也不能替用户操作。新的智能助手 MofuBot 要服务任何网站，Violet 只是第一个接入者。

- 代码放在 `mofubot/`，自带 Go 模块、前端工作区、镜像与许可证，之后整体拆成独立仓库。`api/` 与 `web/` 不搬动。
- 双方只通过[接入协议](https://github.com/VOD-Studio/MofuBot/blob/main/protocol/README.md)通信，互不引用代码。Violet 的对接代码留在 `api/` 与 `web/`。
- 连接由网站发起：网站推送公开内容、登记功能、领取并执行调用。MofuBot 不抓取网站。
- 用户身份由网站用 Ed25519 私钥签发，MofuBot 只有公钥。高风险操作的确认由页面直接提交给网站。MofuBot 被攻破时，既不能伪造用户，也不能代替用户确认。
- 数据存 SQLite，不使用 Violet 的 PostgreSQL。每个网站自行部署，不做多租户托管。
- 单独发版，`mofubot/` 的提交不推动 Violet 的版本号。

没有放进 `api/internal` 与 `web/packages`：服务端和前端会分散在两处，也容易依赖站点代码，日后难以拆分。

没有采用 MofuBot 主动读取网站接口的方案：那要求网站开放端口并交出高权限凭据，权限校验也会移到网站之外。

议题 [#982](https://github.com/VOD-Studio/violet/issues/982)。
