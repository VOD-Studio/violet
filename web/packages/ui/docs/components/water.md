# 新外观组件

`Water*` 是「湖面」新外观的一组通用控件：`WaterButton`、`WaterInput`、`WaterPassword`、`WaterField`、`WaterTextarea`、`WaterSearch`、`WaterSegments`、`WaterMenu`、`WaterContextMenu`、`WaterDialog`、`WaterSwitch`、`WaterRow`、`WaterOption`。它们与旧组件分开命名、同时存在，页面逐个换过来；同类旧组件没有消费方以后再删。新页面和正在按新设计改的页面用这一组，没有改版的页面仍用旧组件，同一个页面里不混用。

颜色只取语义 token，没有写死湖面的色值。需要局部配色的页面在容器上重绑 token；菜单和弹窗挂到 `body`，要把同一个类名传给 `className`。

```tsx
import { WaterButton, WaterDialog, WaterSwitch } from "@violet/ui";

<WaterDialog open={open} onOpenChange={setOpen} title="退出房间" className="chat-lake"
  footer={<>
    <WaterButton variant="soft" onClick={() => setOpen(false)}>取消</WaterButton>
    <WaterButton variant="danger" loading={leaving} onClick={leave}>退出</WaterButton>
  </>}>
  退出后要重新邀请才能回来。
</WaterDialog>
```

| 组件 | 契约 |
| --- | --- |
| `WaterButton` | `variant` 为 solid（默认）、soft、ghost、danger，`size` 为 md（42）、sm（36）。`iconOnly` 是正圆，必须有 `aria-label`。`loading` 时仍可聚焦、点击和提交被忽略。`asChild` 用于链接。ghost 带 `aria-pressed` 或 `aria-expanded` 为真时显示底色，悬停底色可用 `--v-water-button-hover` 换掉。 |
| `WaterInput`、`WaterTextarea` | 原生 input 和 textarea，属性与 `ref` 原样透传。出错传 `aria-invalid`，提示文字由页面写。多行的高度跟着内容走，超过 12rem 内部滚动。放在同色底上时用 `className` 换底色。`WaterInput` 的 `controlSize="lg"` 是 52px 高的药丸，`end` 是框里右端的按钮，宽过一颗图标按钮时用 `--v-water-input-end` 让出位置。 |
| `WaterField`、`WaterPassword` | 成页表单的一项：名字在上，说明和错误占同一行、恒占位，接线规则同 `Field`。`WaterPassword` 右端可以看一眼密码。 |
| `WaterSearch` | 受控。`className` 与 `style` 落外框，其余原生属性和 `ref` 落 input。有字时出现清空按钮，清空后焦点留在输入框。不做防抖。 |
| `WaterSegments` | 原生单选组，各段等宽，2 到 5 段。选中的底先到的一头快、后面一头慢。`track` 给整组加一层半透明的底，直接放在湖面上时用。每段是一个页面时改用 `WaterSegmentLinks`，由 `renderLink` 画链接。 |
| `WaterMenu`、`WaterContextMenu` | Radix 菜单，键盘行为由 Radix 提供，汉字按拼音首字母跳转。`WaterMenuItem` 的图标直接写成第一个子元素，`danger` 用于收不回来的动作。自己定位的菜单可以直接用 `.v-water-menu` 和 `.v-water-menu__item`。 |
| `WaterDialog` | 标题和底部固定，中间滚动。有字段时焦点落在弹窗本身，没有时落到最后一个底部按钮；关闭后回到打开它的按钮。不拦未保存的修改。 |
| `WaterSwitch` | Radix Switch，表单属性原样保留。 |
| `WaterOption` | 原生按钮，默认 `type="button"`。摆在人这一侧的现成答案，按下等于替人说出这句话；`emphasis` 标出推荐的一个，同一组最多一个。 |
| `WaterRow` | 整行是一个原生按钮，行内不能再放按钮。当前项用 `aria-current`，多选用 `aria-pressed`；选中的底由列表画。 |

减弱动态（系统设置或 `[data-motion="reduce"]`）时按钮、菜单、弹窗、开关直接切换；`WaterSegments` 只跟随系统设置。
