import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";

interface WaterRowParts {
	/** 左边的头像或图标。 */
	leading?: ReactNode;
	/** 名字，放不下时省略。 */
	title: ReactNode;
	/** 紧跟名字的小标记。 */
	mark?: ReactNode;
	/** 第一行最右边的时间或人数。 */
	meta?: ReactNode;
	/** 第二行，放不下时省略。 */
	detail?: ReactNode;
	/** 第二行最右边的未读数一类。 */
	badge?: ReactNode;
}

export interface WaterRowProps
	extends WaterRowParts,
		Omit<ComponentProps<"button">, "title" | "children"> {
	/** 行高：md 是 76，sm 是 60。默认 md。 */
	size?: "sm" | "md";
}

/**
 * 新外观的列表行，整行是一个按钮。当前项用 `aria-current`，多选用 `aria-pressed`。
 *
 * @remarks 行自己不画选中的底，由列表决定（聊天列表是湖面伸进来的缺口）。行内不能再放按钮。
 */
export function WaterRow({
	leading,
	title,
	mark,
	meta,
	detail,
	badge,
	size = "md",
	className,
	type = "button",
	...props
}: WaterRowProps) {
	return (
		<button
			data-slot="water-row"
			type={type}
			className={cn("v-water-row", `v-water-row--${size}`, className)}
			{...props}
		>
			{leading}
			<span className="v-water-row__text">
				<span className="v-water-row__line">
					<strong className="v-water-row__title">{title}</strong>
					{mark}
					{meta && <span className="v-water-row__meta">{meta}</span>}
				</span>
				{(detail || badge) && (
					<span className="v-water-row__line">
						<span className="v-water-row__detail">{detail}</span>
						{badge}
					</span>
				)}
			</span>
		</button>
	);
}
