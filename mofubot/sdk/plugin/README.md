# 编写插件

插件是由 MofuBot 启动的独立程序，可以提供工具、命令、钩子和模型来源。它崩溃时不影响 MofuBot，会自动重启；连续失败 5 次后停止，等管理员处理。

> 插件与 MofuBot 使用同一个系统用户运行，不是安全沙箱。安装插件等于信任它的作者，因此只有后台管理员可以安装。

## 安装包

一个 zip 文件，根目录或唯一的顶层目录中包含 `plugin.json`：

```json
{
	"id": "weather",
	"name": "天气",
	"version": "1.0.0",
	"protocol": 1,
	"command": ["./plugin"],
	"platforms": { "linux/arm64": ["./plugin-arm64"] },
	"config": [{ "key": "api_key", "label": "API Key", "type": "secret", "required": true }]
}
```

- `id` 安装后不变。从同一来源安装同一 `id` 的新包即为升级，设置与数据保留；来源不同时先停用并清空配置。
- `command` 以 `./` 开头时相对插件目录查找。官方镜像不含 shell 和脚本解释器，请打包静态编译的程序。
- `config` 的类型有 `text`、`secret`、`number`、`boolean`、`select`。`secret` 加密保存，不会再次显示。

在后台“插件”页上传后默认停用，填好配置再启用。

### 插件目录

把下面这样的 JSON 放在任意 https 地址上，别人在后台“插件市场”里填上它，就能直接安装和更新：

```json
{
  "plugins": [
    {
      "id": "hello",
      "name": "打招呼",
      "version": "1.0.0",
      "description": "会说你好。",
      "author": "作者",
      "homepage": "https://example.com/hello",
      "download": "hello-1.0.0.zip",
      "sha256": "安装包的 SHA-256，64 位十六进制"
    }
  ]
}
```

`download` 可以写相对地址。`version` 与已安装的不同时，市场里会显示更新。缺少校验和、标识或版本的插件不会列出，下载内容与校验和不符时不会安装。

## 用 Go 编写

```go
package main

import (
	"context"
	"encoding/json"

	"github.com/VOD-Studio/mofubot/sdk/plugin"
)

func main() {
	(&plugin.Plugin{
		Tools: []plugin.Tool{{
			ToolInfo: plugin.ToolInfo{Name: "ping", Title: "问候", Description: "测试用。", ReadOnly: true},
			Run: func(context.Context, json.RawMessage, plugin.Scope) (plugin.Result, error) {
				return plugin.Result{Text: "pong"}, nil
			},
		}},
	}).Serve()
}
```

完整示例见 [`examples/plugin-toolbox`](../../examples/plugin-toolbox)，打包：

```bash
CGO_ENABLED=0 go build -o plugin ./examples/plugin-toolbox
zip -j toolbox.zip plugin examples/plugin-toolbox/plugin.json
```

## 能力

| 能力 | 说明 |
| --- | --- |
| 工具 | 由模型决定何时使用。没有标记 `read_only` 的工具每次执行前都要用户在窗口中同意，聊天室里不提供；只改动说话的人自己存在插件里的数据时标记 `own_data`，不用同意，聊天室里也能用；`admin` 工具只给网站管理员 |
| 命令 | 用户在窗口或聊天室里输入 `/名称 参数` 直接执行，不经过模型。名称建议用英文，说明写中文，`aliases` 里可以放中文名。聊天室里不用 @，结果所有人都能看到 |
| `before` 钩子 | 在回答前改写用户的话，或直接给出回答。聊天室里只在有人找 MofuBot 说话时调用，旁听到的消息不经过它 |
| `context` 钩子 | 为这一轮补充背景信息 |
| `after` 钩子 | 回答保存后执行，聊天室里是发出之后 |
| 模型来源 | 出现在后台“模型”页的来源种类中，支持流式输出、工具调用与内容检索用的文本向量 |

钩子超过 5 秒没有结果会被跳过，工具和命令的上限是 2 分钟。插件能看到用户在该网站的标识、名称和对话内容，拿不到登录凭据。保存个人数据时用 `speaker` 区分：`owner` 在聊天室里是整个聊天室。

## 协议

其他语言按以下约定实现即可。消息是 [JSON-RPC 2.0](https://www.jsonrpc.org/specification)，通过标准输入输出传输，每条占一行，UTF-8 编码，不超过 32 MB。标准输出只能用于通信，日志写到标准错误。标准输入关闭时应退出。

字段定义以 [`types.go`](types.go) 为准。

| 方向 | 方法 | 作用 |
| --- | --- | --- |
| 到插件 | `initialize` | 第一个请求，携带配置与数据目录，20 秒内返回提供的能力 |
| 到插件 | `tool/call`、`command/run` | 返回 `{"text": "…", "image": "data:image/png;base64,…"}`，图片的 data URL 不超过 4 MB，太大或格式不对时使用者会看到没有发出来 |
| 到插件 | `hook/before`、`hook/context`、`hook/after` | 只发给声明了对应钩子的插件 |
| 到插件 | `model/generate`、`model/embed` | 只发给提供模型来源的插件 |
| 到 MofuBot | `model/delta`（通知） | `model/generate` 期间的流式增量，用 `stream` 对应到请求 |
| 到 MofuBot | `host/generate` | 用后台配置的“判断与整理”模型完成一次调用 |
| 到 MofuBot | `host/search` | 检索网站的公开内容 |
| 到 MofuBot | `host/render` | 把 HTML 渲染成图片，返回 `{"image": "data:image/jpeg;base64,…"}`，后台没有配置浏览器时返回错误 |
| 双向 | `$/cancel`（通知） | 参数 `{"id": …}`，对方不再需要该请求的结果，仍须应答 |

返回错误时，`error.message` 会作为失败原因交给模型或用户，不要写入密钥。
