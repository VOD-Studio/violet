import type { ComponentProps, ReactNode } from "react";

/** 由宿主提供内容与插入文本的表情；同一张表情在各组里使用相同 ID。 */
export interface EmojiPickerItem {
	id: string;
	name: string;
	content: ReactNode;
	/** 系统表情用 [名称]、自定义表情用 [名称:ID]，颜文字传原文；组件不改写。 */
	placeholder: string;
	/** 参与搜索，并写进读屏说明。 */
	aliases?: readonly string[];
	/** 提供原因后仍可聚焦，但不能选值。 */
	disabledReason?: string;
	/** 已回应的表情垫一层底色；默认不能再选。 */
	selected?: boolean;
}

/** 同一密度的表情集合；action 是宿主的上传等操作，不参与选值。 */
export interface EmojiPickerSection {
	/** 在分组内唯一。 */
	id: string;
	label: string;
	/** 标题右侧的小字，例如「3 / 100」。 */
	note?: string;
	/** small 每行八个，large 每行四个，text 每行三个颜文字。 */
	density: "small" | "large" | "text";
	items: readonly EmojiPickerItem[];
	/** 占第一格的上传等操作，保留自己的焦点行为。 */
	action?: ReactNode;
	/** 没有表情时显示。 */
	emptyMessage?: ReactNode;
	/** 跟在表情后面，有没有表情都显示，例如放满了的提醒或加载失败的重试。 */
	footnote?: ReactNode;
}

/** 面板按给定顺序把所有分组排成一条长列表。 */
export interface EmojiPickerGroup {
	id: string;
	label: string;
	/** 标签与「全部分组」里的封面；省略时用组里的第一张表情。 */
	icon?: ReactNode;
	/** 「全部分组」里跟在数量后面的说明，例如「来自 B 站」。 */
	note?: string;
	sections: readonly EmojiPickerSection[];
}

/** 无业务请求或持久化的选择面板；原生属性与 ref 属于根 div。 */
export interface EmojiPickerPanelProps extends Omit<ComponentProps<"div">, "onSelect"> {
	groups: readonly EmojiPickerGroup[];
	/** `element` 是被选中的按钮，宿主可以拿它的位置做飞出动画。 */
	onSelect: (item: EmojiPickerItem, element: HTMLElement) => void;
	/**
	 * 允许已选项再次触发 onSelect，由宿主决定取消；disabledReason 仍阻止选值。
	 *
	 * @default false
	 */
	allowSelected?: boolean;
	/**
	 * 加载与错误状态不显示旧选项。
	 *
	 * @default ready
	 */
	status?: "ready" | "loading" | "error";
	errorMessage?: string;
	/** 提供后显示重试按钮；组件不会自动发起重试。 */
	onRetry?: () => void;
}
