# 前端代码规范

## Tailwind CSS

### 使用标准间距类名，避免任意值

```tsx
// ❌ 任意值（方括号语法）
className="after:right-[-6px] after:w-[18px]"
className="p-[24px] m-[32px]"

// ✅ 标准类名
className="after:-right-1.5 after:w-4.5"
className="p-6 m-8"
```

任意值绕过 Tailwind 的工具类复用，产生一次性 CSS。间距对照：`0.5`=2px、`1`=4px、`1.5`=6px、`2`=8px、`2.5`=10px、`3`=12px、`3.5`=14px、`4`=16px、`4.5`=18px、`5`=20px、`6`=24px、`8`=32px、`10`=40px、`12`=48px。

没有标准类时可以用任意值（如 `w-[73px]`）。界面颜色使用语义 token，不把可替换的品牌色板写成组件或页面里的固定色值。

类名 canonical 形式（important 后缀、负零消除、逻辑属性改名等）见 `.agents/skills/tailwind-canonical-classes`。

## 站点视觉与焦点

- 功能控件的圆角上限为 `rounded-2xl`（16px）；胶囊用 `rounded-full`，不受这个上限约束。
- 浮起只用偏移 `0 4px`、模糊 `24px`、透明度 `5%` 的软影，不用硬投影。暗色下可用 `ring-1 ring-border` 补充分界；描边本身不表示浮起。
- 输入框和按钮的聚焦环不能被滚动区或折叠层裁掉。裁剪层可留至少 4px 内边距并用等量负外边距抵消（`-m-1 p-1`），也可只裁剪不含可聚焦控件的内层。抽屉和气泡的滚动区同样要留水平余量。

湖面页面是例外：配色、圆角、投影和字体以湖面设计为准，不受上面的圆角上限和投影参数约束。聚焦环要求不变。

- 哪些路径用湖面由 `web/src/routes/__root.tsx` 的 `LAKE_PAGES` 决定，外壳（湖、顶栏、页脚）是 `widgets/LakeShell`。新页面换过去时加进这张表，不自己挂顶栏。
- 共用的颜色在 `web/src/styles/lake-palette.css`，作用域类是 `site-lake`。外壳挂载时也给 `body` 加上它，浮层和提示自动跟着换色。聊天的作用域类是 `chat-lake`，变量在 `web/src/features/chat/ui/lake/lake-theme.css`，挂到 `body` 的浮层要自己带上。
- 卡片、输入框和下拉不描边，靠底色和投影区分。组件库控件在湖面上的尺寸和颜色统一写在 `web/src/styles/lake-controls.css`。

| 要做的东西 | 用 |
| --- | --- |
| 页面宽度、标题一行、返回上一级、空和出错、加载占位 | `shared/ui/lake-page` 的 `LakePage`、`LakeHead`、`LakeBack`、`LakeNotice`、`LakeRetry`、`Shimmer` |
| 上下挨着的两块融成一块 | `shared/ui/water-neck` 的 `WaterNeck` |
| 立在水边带倒影的封面 | `shared/ui/waterside`：一排用 `useWaterside`，排成几排用 `RackMirrors` |
| 白色的岸和一行行的目录 | `shared/ui/shore` 的 `Shore`、`ShoreRow` |
| 正文排版 | `shared/ui/lake-prose` 的 `LAKE_PROSE` |

湖面上的画布由 `web/src/shared/ui/water-stage` 的 `WaterStageProvider` 统一安排，新的水面用 `useWaterScene` 接进去，不另起渲染循环。没有显卡加速时画布不出现，内容和静态背景要照样完整。

改动含可聚焦控件的裁剪容器后，在实际页面依次用 Tab 和点击聚焦控件，检查四边的环都完整。页面组合已有组件时，不为贴合旧页面稿改写控件；优先级见 [ADR-0030](../adr/0030-frontend-pages-use-existing-components.md)。

### 灵伴的过程

灵伴回答时的过程用颜色和动静表示状态，以后有类似的过程展示也照此处理：

- 进行中：头像脚下的水动起来，换一件事就换一种动法，光扫过正在说的那几个字。水和光只画在头像外面，头像图片本身不加东西。
- 做完：水静下来收掉，只留一行弱化色的小结。没做成用警示色的竖条；被人叫停、断线、额度用完、没人点头和话没说完都不是它做错了，用灰色竖条，并给出接下来能点的一步。
- 闲着时：资料卡里的头像站在静水上（`web/src/shared/ui/pond.tsx`）。评论和批注里 AI 写的那条也这样，并在名字后写明「AI 写的」。
- 减少动态效果时，水停在一帧，文字不滚动。
- 展开的步骤不按种类上色，只有没做成的一步用警示色。侧栏里分头做事的帮手是角色，用颜色和轮廓区分彼此，色相取主题的分类色，明度和彩度在 `web/src/styles/agent.css` 里统一定。

## React

组件用 `export function` 声明；组件内部函数用箭头函数。Hooks 回调内联箭头保持一致：

```tsx
export function MyComponent() {
	const handleClick = () => {
		// ...
	};

	return <button onClick={handleClick}>Click</button>;
}
```

## 目录结构（Feature-Sliced Design）

分层与依赖方向见根规范的[架构耦合约束](../../AGENTS.md#架构耦合约束)。feature 内部的实际形态：

```
features/<name>/
├── api/        # client.ts(端点函数) / queries.ts(Query hooks) / keys.ts(query key 工厂)
├── model/      # types.ts(命名 interface DTO)、领域状态
├── ui/         # 组件，平铺；__tests__/ 就近放
└── hooks/      # 按需创建（feature 私有 hooks）
```

- 组件平铺在 `ui/` 下，不建 per-component 子目录；只有 data-table 这类多文件复合组件才有 `components/`、`hooks/`、`utils/`、`styles/` 子目录。
- 新 feature 的装配顺序与文件清单见 `.agents/skills/module-scaffolding`。
