# EmojiPickerPanel

表情选择面板：顶上是搜索框和「看全部分组」，下面一排分组封面，再下面把所有分组连成一条长列表。宽 396px，高 440px 且不超过视口的 62%；窄于 640px 时高 46%。内容、分组、插入规则、最近使用与收藏均由宿主提供，组件不发请求、不读写本地存储、不管理登录，也不决定浮层何时关闭。

## 用法

```tsx
import { EmojiPickerPanel, type EmojiPickerGroup } from "@violet/ui";
import { useState } from "react";

const groups: EmojiPickerGroup[] = [
  {
    id: "faces",
    label: "小黄脸",
    sections: [
      {
        id: "faces",
        label: "小黄脸",
        density: "small",
        items: [
          {
            id: "smile",
            name: "微笑",
            content: "😀",
            placeholder: "[微笑]",
            aliases: ["wx", "smile"],
          },
        ],
      },
    ],
  },
];

function ComposerEmojiPanel() {
  const [text, setText] = useState("");
  return (
    <>
      <textarea
        aria-label="评论内容"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <EmojiPickerPanel
        groups={groups}
        onSelect={(item) => setText((value) => value + item.placeholder)}
      />
    </>
  );
}
```

上例只演示数据流；真实编辑器由宿主在保存的光标处插入。系统表情的 `placeholder` 传 `[名称]`，自定义表情传 `[名称:ID]`，颜文字传原文；组件原样回调整个 item，不推断或改写占位符。

## 公开类型

- `EmojiPickerItem`：`id`、`name`、`content: ReactNode`、`placeholder`；可选 `aliases`、`disabledReason`、`selected`。同一张表情出现在「最近用过」和它自己的分组里时用同一个 ID，搜索结果据此去重。
- `EmojiPickerSection`：`id`、`label`、`density: 'small' | 'large' | 'text'`、`items`；可选 `note`（标题右侧的小字）、`action: ReactNode`、`emptyMessage: ReactNode`（没有表情时）和 `footnote: ReactNode`（跟在表情后面，始终显示）。
- `EmojiPickerGroup`：`id`、`label`、`sections`；可选 `icon`（省略时用组里第一张表情）和 `note`（「全部分组」里跟在数量后面）。
- `EmojiPickerPanelProps` 继承 `Omit<ComponentProps<'div'>, 'onSelect'>`，必传 `groups` 与 `onSelect(item, element)`；可选 `allowSelected`、`status: 'ready' | 'loading' | 'error'`、`errorMessage`、`onRetry()`。`element` 是被选中的按钮，宿主可以从它的位置放出飞行动画。

`className`、`style`、原生 div 属性及 ref 落在根 div。组件与类型从根入口和 `@violet/ui/emoji-picker` 导出。

## 状态归属

| 状态 | 所有者与约定 |
| --- | --- |
| 正在看的分组、滚动位置、搜索词 | 面板自己持有，卸载即忘；打开时停在第一个有表情的分组 |
| 最近使用 | 宿主放在第一组，并在同一次打开内保持顺序，免得点完换了位置 |
| 收藏与上传 | 宿主提供分组；section 的 `action` 放上传控件，`note` 写用量，`footnote` 放「放满了」或加载失败的重试 |
| 不可用 | `disabledReason` 非空时变淡，仍可聚焦并读到原因，不触发选值 |
| 已回应 | `selected` 垫一层底色，名称追加「已回应」；`allowSelected` 时可以再点来取消 |
| 加载与出错 | 不露出旧选项；出错显示原因，传 `onRetry` 后有「重新加载」 |

面板没有浮层开关、焦点陷阱或外部点击监听。写作场景由宿主放进非模态浮层，打开时不抢焦点，并把编辑区算作浮层内部。

## 键盘与读屏

- 标签为 `tablist` / `tab`，只有当前标签可以 Tab 到；左右方向键循环并立即跳转，Home / End 到首尾。
- 表情是普通按钮，整个列表只占一个 Tab 停靠点。方向键在格子间移动焦点，上下按列的相对位置跨组走，Home / End 到整条列表的首尾，Enter / Space 选择。搜索结果同样适用。
- 名称、占位符、别名与不可用原因写在按钮的名称和描述里，封面与图像对读屏隐藏。
- 指针按下标签和表情时不转移焦点，挂载时也不主动聚焦。

## 外观与动效

小表情每行 8 个、高 46px；大表情每行 4 个、高 88px；颜文字每行 3 个、高 40px。

- 滚到哪组，标签上的水滴就跟到哪组：先到的一头快，后面的一头慢慢跟上，标签条同时把那组带到中间。点标签时列表用弹簧滚过去，途中水滴不来回跳；滚轮、触摸或键盘随时接管。
- 「全部分组」从上方落下盖住列表，再点一次或选中一组就收回。
- 选中的表情原地弹一下。
- 系统偏好或宿主 `data-motion="reduce"` 要求减少动态时，全部直接到位。

列表离可视区还远的分组只留出高度，滚近才渲染内容，几千张表情也不影响打开。

React 与纯 HTML 共用 `emoji-picker.css`。Tailwind 宿主在 Tailwind 后加载 `@violet/ui/styles.css`；普通 CSS 宿主先加载 `@violet/ui/tokens.css`，再加载 `@violet/ui/components/emoji-picker.css`。

## 验收边界

共置行为测试覆盖焦点保留、标签与格子的键盘移动、搜索、全部分组、锁住与已回应、加载与出错。滚动跟随、水滴、弹簧与明暗外观需要在浏览器里确认；独立 tarball 的类型与 SSR 由 consumer 检查。
