# Violet 页面与基础设计稿

Claude Design 画布「Violet UED 设计」的保留原稿。2026-11-12 按产品负责人要求删除 71 个组件画板、1 个组件展示画板和 3 个不再引用的资源；组件实现仍由 `@violet/ui` 维护，组件陈列室下线。

- 来源：<https://claude.ai/artifact/SfoRCyVtWY1reJd1mkQXU2#page-15fcfa1df1a8>
- 原导出：<https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8>，2026-11-06 从来源画布副本导出，副本版本 `1793923319-b913`。
- 前台核对：2026-11-12 读取来源画布版本 `1793891370-19be` 的文件清单，12 个前台画板的 sha256 均与本地原稿一致。核对范围记录在 `manifest.json` 的 `frontendSourceVerification`，不代表后台与基础稿也重新比对过在线版本。
- 后台导出：2026-11-30 从[指定的后台画布](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#page-d085a638860c)下载官方项目 ZIP，按画板替换 19 个 HTML。文件名、相对资源路径和运行时均沿用导出包。前台、基础与状态稿未随这次导出更新。
- 后台改版：2026-11-30 在同一画布（版本 `1796053938-6581`）把概览重画为数据优先的便当格仪表盘（#830），全部后台画板换成双轨侧栏，按项目真实模型重画人设与 Bot（#848），补画实时状态、MCP 接入、用户上传表情与前台文章详情（#858），并按「小表情 / 贴纸」两档重画表情页（#846）；为尚未实现的议题补画系统维护（#349 #351 #352 #353）、素材引用与清理（#354 #355 #411）、Bot 作用域与头像（#410 #412）、系列封面异步生成（#273）和聊天 Bot 流式回复（#417）。这批画板由画布文件直接导出，`/_blob/` 引用改写为 `assets/` 相对路径，记录在 `manifest.json` 的 `redesign`。
- 设计优先级：[ADR-0030](../../adr/0030-frontend-pages-use-existing-components.md)。已有组件的外观、交互与 API 优先于旧页面稿；页面稿用于布局、内容层级与页面级流程。

## 保留范围

| 页面 | `canvas.json` 的 `page` | 画板数 |
|---|---|---|
| 基础 | `foundation` | 3：基础规范、站点结构、背景 |
| 图标 | `icons` | 1 |
| 页面 | `site` | 14：含新增的文章详情与 Bot 流式回复 |
| 后台 | `admin` | 25：19 个页面、5 个补画页、1 个侧栏方向对照 |
| 状态 | `states` | 2：加载、空状态与错误 |
| 简历 | `resume` | 19：内容概念 2、工作区与编辑器 9（含 2 块未选用）、公开与私密链接 5、模板 2、后台 1 |
| （组件） | — | 2：导航与页脚，供页面画板 `dc-import` |

`project/` 保存 66 个 `.dc.html` 和裁剪后的 `canvas.json`。其中 25 个后台画板、文章详情、Bot 流式回复与 19 个简历画板可从本地 HTTP 服务直接打开；页面画板依赖的 `Header`、`Footer` 一并归档。`project/assets/` 是这些画板引用的 39 个素材；保留导出的文件名和扩展名，以便 HTML 按相对路径加载。`_blob/` 继续保留旧格式的 44 个资源。

`canvas.json` 的画板、排序与页面列表已移除组件和组件展示项；它是本地派生索引，不再声明与上游逐字节一致。原索引 sha256 留在 `manifest.json` 的 `selection.originalCanvasSha256`；`project` 和 `blobs` 保存当前文件的校验值。

## 后台画板

在 GitHub 上看「全页图」不用登录设计工具；要试筛选、切换视图等交互，打开「在线画板」，或在本目录执行 `python3 -m http.server 8765 --bind 127.0.0.1 --directory project`，再访问 `http://127.0.0.1:8765/Admin.dc.html`。其他页面只需替换文件名。浏览器直接打开本地文件可能会拦截脚本。

[改版总单 #828](https://github.com/VOD-Studio/violet/issues/828) 收录页面范围；[工作区导航 #829](https://github.com/VOD-Studio/violet/issues/829) 跨页验收。「后台 · 概览」已发布为数据优先的便当格，[#830](https://github.com/VOD-Studio/violet/issues/830) 按这张画板实现 `/admin`，不再补画或评选另一版概览。图中的数字是样例，实施时要接真实统计。

所有后台画板共用双轨侧栏：深色分区轨加随分区切换的面板，收起后悬停分区弹出浮卡。正文按对应画板核对布局与操作，再用项目的真实数据和权限决定保留、调整或删除哪些功能；与项目不符的改稿项已评论到各页工单，UED 有而项目没有的功能见 #849。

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
| [实时状态](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-AdminPresence) | [看图](previews/admin/AdminPresence.webp) | [AdminPresence.dc.html](project/AdminPresence.dc.html) | [#858](https://github.com/VOD-Studio/violet/issues/858) |
| [MCP 接入](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-AdminMcp) | [看图](previews/admin/AdminMcp.webp) | [AdminMcp.dc.html](project/AdminMcp.dc.html) | [#858](https://github.com/VOD-Studio/violet/issues/858) |
| [用户上传表情](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-AdminCustomEmoji) | [看图](previews/admin/AdminCustomEmoji.webp) | [AdminCustomEmoji.dc.html](project/AdminCustomEmoji.dc.html) | [#858](https://github.com/VOD-Studio/violet/issues/858) |
| [素材引用与清理](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-AdminMediaRefs) | [看图](previews/admin/AdminMediaRefs.webp) | [AdminMediaRefs.dc.html](project/AdminMediaRefs.dc.html) | [#354](https://github.com/VOD-Studio/violet/issues/354) [#355](https://github.com/VOD-Studio/violet/issues/355) [#411](https://github.com/VOD-Studio/violet/issues/411) |
| [系列封面生成](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-AdminSeriesCover) | [看图](previews/admin/AdminSeriesCover.webp) | [AdminSeriesCover.dc.html](project/AdminSeriesCover.dc.html) | [#273](https://github.com/VOD-Studio/violet/issues/273) |
| [侧栏三个方向](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-AdminSidebarDirections) | [看图](previews/admin/AdminSidebarDirections.webp) | [AdminSidebarDirections.dc.html](project/AdminSidebarDirections.dc.html) | [#829](https://github.com/VOD-Studio/violet/issues/829) |

侧栏三个方向是选型对照，选定的是 A「双轨」，B、C 不实施。系统页的 SQL 控制台、数据导出、备份与恢复对应 #349 #353 #351 #352；人设与 Bot 的作用域、头像对应 #410 #412。

## 前台补稿

| 在线画板 | 全页图 | 导出 HTML | 工单 |
|---|---|---|---|
| [Bot 流式回复](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-ChatBotStream) | [看图](previews/site/ChatBotStream.webp) | [ChatBotStream.dc.html](project/ChatBotStream.dc.html) | [#417](https://github.com/VOD-Studio/violet/issues/417) |
| [文章详情](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-BlogPost) | [看图](previews/site/BlogPost.webp) | [BlogPost.dc.html](project/BlogPost.dc.html) | [#858](https://github.com/VOD-Studio/violet/issues/858) |

文章详情按现有 `BlogDetailPage` 的结构出稿：页头、阅读轨迹目录（悬停展开）、段落批注、嵌入卡、章节导航、评论与全书目录。右侧目录保持原设计。

## 简历画板

[简历模块需求 #875](https://github.com/VOD-Studio/violet/issues/875)（T1 [#876](https://github.com/VOD-Studio/violet/issues/876)、T2 [#877](https://github.com/VOD-Studio/violet/issues/877)、T3 [#878](https://github.com/VOD-Studio/violet/issues/878)、T4 [#879](https://github.com/VOD-Studio/violet/issues/879)）的设计稿，画布页面为[「简历」](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#page-resume)。`feat/resume-core` 上已有的前端界面不作依据，按这批画板重做。

| 画板 | 全页图 | 导出 HTML | 对应 |
|---|---|---|---|
| [内容概念](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-ResumeContent) | [看图](previews/resume/ResumeContent.webp) | [ResumeContent.dc.html](project/ResumeContent.dc.html) | 内容模型：9 组 50 余项、8 种形态、6 类投递对象、多页规则 |
| [经历与项目条目](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-ResumeExperience) | [看图](previews/resume/ResumeExperience.webp) | [ResumeExperience.dc.html](project/ResumeExperience.dc.html) | 条目字段、要点类型、特殊情况 |
| [我的简历](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-ResumeStudio) | [看图](previews/resume/ResumeStudio.webp) | [ResumeStudio.dc.html](project/ResumeStudio.dc.html) | T1 `/resumes` |
| [编辑器](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-ResumeEditorB) | [看图](previews/resume/ResumeEditorB.webp) | [ResumeEditorB.dc.html](project/ResumeEditorB.dc.html) | T1 `/resumes/$id` |
| 编辑器 · 旧三栏（未选用） | [看图](previews/resume/ResumeEditor.webp) | [ResumeEditor.dc.html](project/ResumeEditor.dc.html) | 仅作对照，已被方向 B 取代 |
| 编辑器 · 方向 A：纸上直接改（未选用） | [看图](previews/resume/ResumeEditorA.webp) | [ResumeEditorA.dc.html](project/ResumeEditorA.dc.html) | 仅作对照，不实施 |
| 编辑器 · 发布 | [看图](previews/resume/ResumeEditorPublish.webp) | [ResumeEditorPublish.dc.html](project/ResumeEditorPublish.dc.html) | T1 发布与完整性检查 |
| 编辑器 · 历史版本 | [看图](previews/resume/ResumeEditorHistory.webp) | [ResumeEditorHistory.dc.html](project/ResumeEditorHistory.dc.html) | T1 快照与恢复 |
| 编辑器 · 导入项目 | [看图](previews/resume/ResumeEditorImport.webp) | [ResumeEditorImport.dc.html](project/ResumeEditorImport.dc.html) | T1 站内项目与 GitHub 快照 |
| 编辑器 · 分享与公开 | [看图](previews/resume/ResumeEditorShare.webp) | [ResumeEditorShare.dc.html](project/ResumeEditorShare.dc.html) | T1 公开主简历、T3 私密链接 |
| 编辑器 · 导出 PDF | [看图](previews/resume/ResumeEditorExport.webp) | [ResumeEditorExport.dc.html](project/ResumeEditorExport.dc.html) | T2 |
| [公开页](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-ResumePublic) | [看图](previews/resume/ResumePublic.webp) | [ResumePublic.dc.html](project/ResumePublic.dc.html) | T1 `/users/$username/resume`、`/resume` |
| 公开页 · 未公开 | [看图](previews/resume/ResumePublicEmpty.webp) | [ResumePublicEmpty.dc.html](project/ResumePublicEmpty.dc.html) | T1 |
| [私密链接](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-ResumeShareLink) | [看图](previews/resume/ResumeShareLink.webp) | [ResumeShareLink.dc.html](project/ResumeShareLink.dc.html) | T3 `/r/$token` |
| 私密链接 · 访问码 | [看图](previews/resume/ResumeShareLinkGate.webp) | [ResumeShareLinkGate.dc.html](project/ResumeShareLinkGate.dc.html) | T3（演示码 382914） |
| 私密链接 · 失效 | [看图](previews/resume/ResumeShareLinkGone.webp) | [ResumeShareLinkGone.dc.html](project/ResumeShareLinkGone.dc.html) | T3 |
| [七套模板](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-ResumeTemplates) | [看图](previews/resume/ResumeTemplates.webp) | [ResumeTemplates.dc.html](project/ResumeTemplates.dc.html) | T1、T3 模板 |
| 简历纸面（组件） | [看图](previews/resume/ResumePaper.webp) | [ResumePaper.dc.html](project/ResumePaper.dc.html) | 模板唯一来源 |
| [后台 · 简历](https://claude.ai/artifact/1wmjWasieMjQjBJYDoX8b8#play-AdminResumes) | [成员](previews/resume/AdminResumes.webp) · [成员详情](previews/resume/AdminResumesMember.webp) · [渲染服务](previews/resume/AdminResumesRenderer.webp) · [审计记录](previews/resume/AdminResumesAudit.webp) | [AdminResumes.dc.html](project/AdminResumes.dc.html) | T1 治理、T2 渲染服务、T3 链接联动 |

2026-12-04 按画布版本 `1796354493-63ee` 重新核对：只有「后台 · 简历」改过稿，其余已归档的简历画板与 12 月 3 日一致；当时未归档的两块编辑器对照稿同日补齐，画布「简历」页的 19 块画板现已全部归档。新稿分「成员 / 渲染服务 / 审计记录」三个标签：成员表支持状态筛选与搜索，详情抽屉里查看该成员的简历与私密链接、单独设置份数上限、下架或恢复公开。

几条实现时要守住的约定：

- **纸面是唯一模板来源**。`ResumePaper` 同时服务编辑器预览、公开页、私密链接和打印路由；按块实测高度分页，条目不拆，区块标题不落页底，续页有页眉与「续」，多页才显示页码。七套模板只改排版，不改内容与分页规则。
- **内容模型**：个人信息是自定义键值、默认不对外；求职意向单独成块，期望薪资默认不对外；工作经历是「公司 → 职位 → 子项目」；要点可单独隐藏、按私密链接挑选，并带「背景 / 做法 / 难点与方案 / 结果」类型。证书、语言、科研、作品集是独立区块，实习是工作经历的类型。
- **后台只看标题、状态和统计**，不显示正文与工作稿，也不能单独吊销私密链接。下架公开主简历会一并停用其私密链接、通知成员原因并写审计记录；恢复公开不会自动恢复链接。
- **编辑器选用「像写文档」方向**：左侧文档直接编辑，右侧实时预览并与左侧滚动联动。旧三栏编辑器与「纸上直接改」方向只作对照归档，不实施。
- 演示数据（林间、云栖支付等）为虚构；画板里的 `view`、`state` 属性只用于切换演示状态。

## 校验

在本目录执行：

```bash
jq -r '.project | to_entries[] | "\(.value)  project/\(.key)"' manifest.json | shasum -a 256 -c --quiet
jq -r '.blobs | to_entries[] | "\(.value.sha256)  _blob/\(.key)"' manifest.json | shasum -a 256 -c --quiet
```

## 阅读限制

原稿保留内联 CSS、`<x-dc>` 模板与 `<script type="text/x-dc">` 取值逻辑，不直接复制为生产代码。页面中的示例数字、昵称、版本号与内容不是产品数据契约。

后台预览使用官方导出的 `project/_runtime/`。原稿仍会请求 Google Fonts；部分页面加载时，浏览器会先请求 `{{…}}` 形式的图片模板地址并收到 404，运行时替换为 `assets/` 下的真实图片。其余页面沿用旧原稿，`dc-import` 可能引用已移除的 Header、Footer 等组件（文章详情同样如此，本地预览与全页图里页头和页脚为空）；这些旧稿仍应到来源画布查看。

组件原稿可从删除前的提交 `e176bfe03` 追溯，例如：

```bash
git show e176bfe03:docs/design/ued/project/Header.dc.html
```

## 更新

后续只更新保留范围内的页面、基础、图标与状态稿；后台原稿独立维护。重新导出时保持 `.dc.html` 原文，重建派生索引和 sha256 清单，不重新引入已删除的组件画板或陈列室。
