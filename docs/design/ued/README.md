# Violet 页面与基础设计稿

Claude Design 画布「Violet UED 设计」的保留原稿。2026-11-12 按产品负责人要求删除 71 个组件画板、1 个组件展示画板和 3 个不再引用的资源；组件实现仍由 `@violet/ui` 维护，组件陈列室下线。

- 来源：<https://claude.ai/artifact/SfoRCyVtWY1reJd1mkQXU2#page-15fcfa1df1a8>
- 原导出：<https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8>，2026-11-06 从来源画布副本导出，副本版本 `1793923319-b913`。
- 前台核对：2026-11-12 读取来源画布版本 `1793891370-19be` 的文件清单，12 个前台画板的 sha256 均与本地原稿一致。核对范围记录在 `manifest.json` 的 `frontendSourceVerification`，不代表后台与基础稿也重新比对过在线版本。
- 后台导出：2026-11-30 从[指定的后台画布](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#page-d085a638860c)下载官方项目 ZIP，按画板替换 19 个 HTML。文件名、相对资源路径和运行时均沿用导出包。前台、基础与状态稿未随这次导出更新。
- 设计优先级：[ADR-0030](../../adr/0030-frontend-pages-use-existing-components.md)。已有组件的外观、交互与 API 优先于旧页面稿；页面稿用于布局、内容层级与页面级流程。

## 保留范围

| 页面 | `canvas.json` 的 `page` | 画板数 |
|---|---|---|
| 基础 | `foundation` | 3：基础规范、站点结构、背景 |
| 图标 | `icons` | 1 |
| 页面 | `site` | 12 |
| 后台 | `admin` | 19 |
| 状态 | `states` | 2：加载、空状态与错误 |

`project/` 保存 37 个 `.dc.html` 和裁剪后的 `canvas.json`。其中 19 个后台页面可从本地 HTTP 服务直接打开。`project/assets/` 是这次后台导出引用的 34 个素材；保留导出的文件名和扩展名，以便 HTML 按相对路径加载。`_blob/` 继续保留旧格式的 44 个资源。

`canvas.json` 的画板、排序与页面列表已移除组件和组件展示项；它是本地派生索引，不再声明与上游逐字节一致。原索引 sha256 留在 `manifest.json` 的 `selection.originalCanvasSha256`；`project` 和 `blobs` 保存当前文件的校验值。

## 后台画板

在 GitHub 上看「全页图」不用登录设计工具；要试筛选、切换视图等交互，打开「在线画板」，或在本目录执行 `python3 -m http.server 8765 --bind 127.0.0.1 --directory project`，再访问 `http://127.0.0.1:8765/Admin.dc.html`。其他页面只需替换文件名。浏览器直接打开本地文件可能会拦截脚本。

[改版总单 #828](https://github.com/VOD-Studio/violet/issues/828) 收录页面范围；[工作区导航 #829](https://github.com/VOD-Studio/violet/issues/829) 跨页验收。**概览图只记录现状，不是获批的仪表盘方案。** #830 先评审「待办优先」和「数据优先」两版。其余页面按对应画板核对布局与操作，再用项目的真实数据和权限决定保留、调整或删除哪些功能。

| 在线画板 | 全页图 | 导出 HTML | 工单 |
|---|---|---|---|
| [概览](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-2948832d6313) | [看图](previews/admin/Admin.webp) | [Admin.dc.html](project/Admin.dc.html) | [#830](https://github.com/VOD-Studio/violet/issues/830) |
| [文章](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-ff3ebe7b54e0) | [看图](previews/admin/AdminPosts.webp) | [AdminPosts.dc.html](project/AdminPosts.dc.html) | [#831](https://github.com/VOD-Studio/violet/issues/831) |
| [写文章](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-8eb191a0c106) | [看图](previews/admin/AdminEditor.webp) | [AdminEditor.dc.html](project/AdminEditor.dc.html) | [#832](https://github.com/VOD-Studio/violet/issues/832) |
| [评论](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-452fb646ce3a) | [看图](previews/admin/AdminComments.webp) | [AdminComments.dc.html](project/AdminComments.dc.html) | [#833](https://github.com/VOD-Studio/violet/issues/833) |
| [素材](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-71362ecb8245) | [看图](previews/admin/AdminMedia.webp) | [AdminMedia.dc.html](project/AdminMedia.dc.html) | [#834](https://github.com/VOD-Studio/violet/issues/834) |
| [成员与权限](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-b6deacaf7084) | [看图](previews/admin/AdminPeople.webp) | [AdminPeople.dc.html](project/AdminPeople.dc.html) | [#835](https://github.com/VOD-Studio/violet/issues/835) |
| [设置](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-c8866382cfae) | [看图](previews/admin/AdminSettings.webp) | [AdminSettings.dc.html](project/AdminSettings.dc.html) | [#836](https://github.com/VOD-Studio/violet/issues/836) |
| [系统](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-5e6183634b25) | [看图](previews/admin/AdminSystem.webp) | [AdminSystem.dc.html](project/AdminSystem.dc.html) | [#837](https://github.com/VOD-Studio/violet/issues/837) |
| [手记](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-ddd77d368691) | [看图](previews/admin/AdminJournal.webp) | [AdminJournal.dc.html](project/AdminJournal.dc.html) | [#838](https://github.com/VOD-Studio/violet/issues/838) |
| [推文](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-957adf9eed3a) | [看图](previews/admin/AdminTweets.webp) | [AdminTweets.dc.html](project/AdminTweets.dc.html) | [#839](https://github.com/VOD-Studio/violet/issues/839) |
| [项目](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-ebf359dbfca8) | [看图](previews/admin/AdminProjects.webp) | [AdminProjects.dc.html](project/AdminProjects.dc.html) | [#840](https://github.com/VOD-Studio/violet/issues/840) |
| [标签](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-d03ec8c0fd1a) | [看图](previews/admin/AdminTags.webp) | [AdminTags.dc.html](project/AdminTags.dc.html) | [#841](https://github.com/VOD-Studio/violet/issues/841) |
| [转载订阅](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-a759961a35f6) | [看图](previews/admin/AdminFeeds.webp) | [AdminFeeds.dc.html](project/AdminFeeds.dc.html) | [#842](https://github.com/VOD-Studio/violet/issues/842) |
| [友链](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-b8a2e6e4503e) | [看图](previews/admin/AdminFriends.webp) | [AdminFriends.dc.html](project/AdminFriends.dc.html) | [#843](https://github.com/VOD-Studio/violet/issues/843) |
| [公告](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-b012f79219e7) | [看图](previews/admin/AdminNotices.webp) | [AdminNotices.dc.html](project/AdminNotices.dc.html) | [#844](https://github.com/VOD-Studio/violet/issues/844) |
| [图集](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-404398d2bf31) | [看图](previews/admin/AdminGalleries.webp) | [AdminGalleries.dc.html](project/AdminGalleries.dc.html) | [#845](https://github.com/VOD-Studio/violet/issues/845) |
| [表情](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-2ef30d5c158b) | [看图](previews/admin/AdminEmoji.webp) | [AdminEmoji.dc.html](project/AdminEmoji.dc.html) | [#846](https://github.com/VOD-Studio/violet/issues/846) |
| [音乐](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-70c016fc067d) | [看图](previews/admin/AdminMusic.webp) | [AdminMusic.dc.html](project/AdminMusic.dc.html) | [#847](https://github.com/VOD-Studio/violet/issues/847) |
| [人设与 Bot](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-3f41d8339ae2) | [看图](previews/admin/AdminAI.webp) | [AdminAI.dc.html](project/AdminAI.dc.html) | [#848](https://github.com/VOD-Studio/violet/issues/848) |

## 校验

在本目录执行：

```bash
jq -r '.project | to_entries[] | "\(.value)  project/\(.key)"' manifest.json | shasum -a 256 -c --quiet
jq -r '.blobs | to_entries[] | "\(.value.sha256)  _blob/\(.key)"' manifest.json | shasum -a 256 -c --quiet
```

## 阅读限制

原稿保留内联 CSS、`<x-dc>` 模板与 `<script type="text/x-dc">` 取值逻辑，不直接复制为生产代码。页面中的示例数字、昵称、版本号与内容不是产品数据契约。

后台预览使用官方导出的 `project/_runtime/`。原稿仍会请求 Google Fonts；部分页面加载时，浏览器会先请求 `{{…}}` 形式的图片模板地址并收到 404，运行时替换为 `assets/` 下的真实图片。其余页面沿用旧原稿，`dc-import` 可能引用已移除的 Header、Footer 等组件；这些旧稿仍应到来源画布查看。

组件原稿可从删除前的提交 `e176bfe03` 追溯，例如：

```bash
git show e176bfe03:docs/design/ued/project/Header.dc.html
```

## 更新

后续只更新保留范围内的页面、基础、图标与状态稿；后台原稿独立维护。重新导出时保持 `.dc.html` 原文，重建派生索引和 sha256 清单，不重新引入已删除的组件画板或陈列室。
