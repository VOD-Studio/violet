import { cn } from "cn";
import type { ComponentProps } from "react";

export type WaterInputProps = ComponentProps<"input">;

/** 新外观的输入框。名称用 `<label>` 或 `aria-label` 给出，出错时传 `aria-invalid`。 */
export function WaterInput({ className, ...props }: WaterInputProps) {
	return <input data-slot="water-input" className={cn("v-water-input", className)} {...props} />;
}

export type WaterTextareaProps = ComponentProps<"textarea">;

/** 多行的输入框，写到第几行就有多高，到上限后内部滚动。 */
export function WaterTextarea({ className, ...props }: WaterTextareaProps) {
	return (
		<textarea
			data-slot="water-textarea"
			className={cn("v-water-input v-water-input--multiline", className)}
			{...props}
		/>
	);
}
