# 文档责任地图

功能/模块增删、架构变更时,按下表同步对应文档;提交前核对。地图本身描述「哪类变更归哪个文档」,与具体功能无关,新增文档种类时在此登记一行。

| 变更类型 | 需同步的文档 | 同步内容 |
|---|---|---|
| 新功能/新模块上线 | 根 `README.md` | 「功能特性」列表加一行能力级描述(不列实现细节) |
| 后端新模块(domain 新目录) | `api/README.md` | 模块清单、端点表、目录结构说明(若有) |
| 前端新 feature 目录 | `web/README.md` | 目录结构说明与 feature 清单(若有) |
| 架构调整(分层/装配方式变化) | `AGENTS.md` 架构节 + 根 `README.md` 技术栈表 | 两处必须同一次提交内一致 |
| 新增/变更 MCP server | `docs/guides/mcp-servers.md` | server 清单与能力描述 |
| 部署/发版流程变化 | `docs/deploy/release-runbook.md` | 流程步骤与拓扑图 |
| 新增面向开发者的指南 | `docs/README.md` | 文档索引登记 |
| 组件库单元或开发流程变化 | 包 README / AGENTS.md、包内 docs 及 `violet-ui` skill | 清单状态、同源示例、构建与独立消费流程同步 |
| 独立可复用包或其交付流程变化 | 包内 README / API / 开发说明、`web/README.md` 与 `docs/README.md` | 公开入口、同源示例、tarball 独立消费与发布前检查同步 |
| MofuBot 能力、配置或协议变化 | `mofubot/README.md`、`mofubot/docs/`、`mofubot/protocol/README.md`、`mofubot/CHANGELOG.md` | 使用方式、环境变量与协议正文同步；更新日志独立维护，不进根目录的 `CHANGELOG.md` |
| 编辑器功能面变化(扩展、Slash/工具栏项、数学宏、图块格式、卡片围栏) | `web/src/features/editor/docs/` 各章节 md 与同目录漂移测试 | 手册章节记载同步,新增能力在 `docs-coverage.test.ts` 关键词表登记 |

## 下线功能

删除模块时反向执行:从上述文档移除对应条目;迁移历史(`api/migrations/`)与 ADR(`docs/adr/`)是 append-only 记录,不回改。

## 判定

- 只改 bug/重构/改内部实现 → 不动文档。
- 用户可感知的能力变化(新页面、新端点、新配置项) → 必须同步。
- 拿不准 → 按「新读者能否凭文档正确理解系统现状」判定。

## 新建文档决策

默认**不新建**文档——代码、commit message、AGENTS.md 能承载的不另立文件。仅以下情况新建,先在此表登记再动笔:

| 情况 | 文档类型 | 落点 | 判据 |
|---|---|---|---|
| 做了难以逆转的技术选型,「为什么选 X 不选 Y」未来会被问 | ADR | `docs/adr/NNN-slug.md` | 决策一旦反悔成本高 |
| 团队要反复遵守的代码约定 | guide | `docs/guides/` | 第三个人会写错的地方 |
| 有人要照着执行的操作流程(部署/配置/联调) | guide/runbook | `docs/guides/` 或 `docs/deploy/` | 有明确步骤可照做 |
| 组件库开发与消费方反复查阅的指南 | 包内指南 | `web/packages/ui/docs/` | 包内为唯一正文，文档索引只链接；验证使用独立消费者与实际业务页面 |
| 独立可复用包的消费与维护指南 | 包内 API / 开发说明 | 对应 `web/packages/<name>/docs/api.md` 与 `DEVELOPMENT.md` | README 放使用入口；可执行示例同源校验，文档索引只链接 |
| 功能开发前的需求拆解 | PRD Issue + 子 Issue | GitHub Issues；仓库只保留索引链接 | 归属 feature 分支；仅 `gh` 不可用时降级到 `docs/prd/` 与 `docs/issues/` |
| 外部设计工具产出、需留存原稿的设计稿 | 设计稿归档 | `docs/design/<name>/` | 原稿用于来源核验，附 sha256 清单；页面稿不覆盖当前组件契约，按现行设计优先级实施 |
| 单个功能的对外说明 | README 一行 | 对应 README | 不为此建新文件 |

不建:内部实现 walkthrough(代码自表达)、一次性 bug 修复过程(commit 够)、调研草稿无沉淀价值。

## 写作约束

读者与任务先行:动笔前能说出「这篇回答什么人的什么问题」,说不出的不写。规则:

1. **具体物优先**:命令、路径、代码块、表格先于抽象描述。一节里没有任何可复制执行的东西,这节是空的。
2. **不复述代码**:函数签名、目录清单、配置默认值由源码自表达,写进文档即缓存,必漂移。
3. **禁模板结构**:不写「背景/概述/核心特性/总结」四件套,不以「未来展望」收尾。
4. **一句一事实**:删掉任何一句不损失信息就删。特征词自查:「不仅…更…」「标志着」「致力于」「进一步提升」「强大而灵活」——出现即重写。
5. **篇幅上限**:README 功能一行;guide 以「一个新人能照做」为准;ADR 一页内。
6. 交付前通读一遍,按 `humanizer-zh` skill 的清单扫 AI 痕迹(若有该 skill)。
