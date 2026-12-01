"use client";

import { cn } from "cn";
import { Slot } from "radix-ui";
import { useComposedRefs } from "radix-ui/internal";
import type { HTMLAttributes, ReactElement, Ref } from "react";
import { type ListHighlightMode, useListHighlight } from "./use-list-highlight";

export type { ListHighlightMode } from "./use-list-highlight";

/** 不增加 DOM 层级；子元素透传原生属性与 ref，容器的 ::before 与 ::after 分别承载临时和选中底色。 */
export interface ListHighlightProps extends Omit<HTMLAttributes<HTMLElement>, "children"> {
	children: ReactElement;
	ref?: Ref<HTMLElement>;
	/** pointer 跟随悬停与键盘焦点；focus 跟随实际焦点；active 只跟随条目的 active。 */
	mode?: ListHighlightMode;
}

/** 分别呈现交互落点与持久选择，不接管选值、点击、焦点或键盘导航。 */
export function ListHighlight({
	children,
	mode = "pointer",
	className,
	ref,
	...props
}: ListHighlightProps) {
	const highlight = useListHighlight({ mode });
	const composedRef = useComposedRefs(ref, highlight.ref);
	return (
		<Slot.Root
			{...props}
			ref={composedRef}
			className={cn("v-list-highlight", className)}
			data-list-highlight=""
		>
			{children}
		</Slot.Root>
	);
}

/** 子元素保留原生语义；滑块目标与持久选中均由宿主传入，二者互不替代。 */
export interface ListHighlightItemProps extends Omit<HTMLAttributes<HTMLElement>, "children"> {
	children: ReactElement;
	ref?: Ref<HTMLElement>;
	/** 没有临时悬停或焦点目标时，滑块回落到此项。 */
	active?: boolean;
	/** 悬停不会改变选择；唯一选中项变更时底色滑至新项。读屏语义由宿主设置。 */
	selected?: boolean;
}

/** 标记可跟随的条目；不额外渲染包裹元素。 */
export function ListHighlightItem({
	children,
	active,
	selected,
	className,
	...props
}: ListHighlightItemProps) {
	return (
		<Slot.Root
			{...props}
			className={cn("v-list-highlight__item", className)}
			data-list-highlight-item=""
			data-list-highlight-active={active || undefined}
			data-list-highlight-selected={selected || undefined}
		>
			{children}
		</Slot.Root>
	);
}
