import { cn } from "cn";
import { Slot } from "radix-ui";
import {
	type ComponentProps,
	cloneElement,
	type HTMLAttributes,
	isValidElement,
	type MouseEvent,
} from "react";
import { type WaterButtonVariantProps, waterButtonVariants } from "./styles";

export interface WaterButtonProps extends ComponentProps<"button"> {
	/** solid 是一处最多一个的主要动作，ghost 悬停才有底，danger 用于删除和退出。默认 solid。 */
	variant?: WaterButtonVariantProps["variant"];
	/** 默认 md（高 42），sm 高 36。 */
	size?: WaterButtonVariantProps["size"];
	/** 只有图标的圆按钮，必须带 `aria-label`。 */
	iconOnly?: boolean;
	/** 等待结果：仍可聚焦，点击被忽略。 */
	loading?: boolean;
	/** 把外观和属性交给唯一的子元素，用于链接。等待或禁用时子元素点不动。 */
	asChild?: boolean;
}

/** 新外观的按钮。带 `aria-pressed` 或 `aria-expanded` 时，按下的样子由它们决定。 */
export function WaterButton({
	variant,
	size,
	iconOnly,
	loading = false,
	asChild = false,
	className,
	type = "button",
	disabled = false,
	children,
	onClick,
	...props
}: WaterButtonProps) {
	const shared = {
		...props,
		"data-slot": "water-button",
		className: cn(waterButtonVariants({ variant, size, iconOnly }), className),
	};
	if (asChild) {
		if (!isValidElement<HTMLAttributes<HTMLElement>>(children)) {
			throw new Error("WaterButton asChild 需要一个 React 元素");
		}
		const child = children.props;
		// 链接没有 disabled，在捕获阶段拦住，子元素自己的点击也不触发
		const guard = (event: MouseEvent<HTMLElement>) => {
			if (!loading && !disabled) return false;
			event.preventDefault();
			event.stopPropagation();
			return true;
		};
		return (
			<Slot.Root {...shared} onClick={onClick}>
				{cloneElement(children, {
					"aria-busy": loading || child["aria-busy"],
					"aria-disabled": disabled || child["aria-disabled"],
					tabIndex: disabled ? -1 : child.tabIndex,
					onClickCapture: (event) => {
						if (!guard(event)) child.onClickCapture?.(event);
					},
					onAuxClickCapture: (event) => {
						if (!guard(event)) child.onAuxClickCapture?.(event);
					},
				})}
			</Slot.Root>
		);
	}
	return (
		<button
			{...shared}
			type={type}
			disabled={disabled}
			aria-busy={loading || undefined}
			onClick={(event: MouseEvent<HTMLButtonElement>) => {
				// 提交按钮的默认动作也要拦住，否则等待时还能再提交一次
				if (loading) event.preventDefault();
				else onClick?.(event);
			}}
		>
			{loading && <span aria-hidden="true" className="v-water-button__spinner" />}
			{!(loading && iconOnly) && children}
		</button>
	);
}
