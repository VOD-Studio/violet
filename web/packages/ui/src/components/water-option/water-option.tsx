import { cn } from "cn";
import type { ComponentProps } from "react";

export interface WaterOptionProps extends ComponentProps<"button"> {
	/** 推荐选的那一个，水位高一点。 */
	emphasis?: boolean;
}

/** 一句还没说出口的话：胶囊底部有一点水，指针移上来水位升高，按下就替人说出去。 */
export function WaterOption({
	emphasis = false,
	type = "button",
	className,
	children,
	...props
}: WaterOptionProps) {
	return (
		<button
			data-slot="water-option"
			data-emphasis={emphasis || undefined}
			type={type}
			className={cn("v-water-option", className)}
			{...props}
		>
			<svg
				aria-hidden="true"
				className="v-water-option__water"
				viewBox="0 0 100 60"
				preserveAspectRatio="none"
			>
				<path d="M0 5C18 0 30 9 50 5S82 1 100 5V64H0Z" />
			</svg>
			<span className="v-water-option__label">{children}</span>
		</button>
	);
}
