"use client";

import { cn } from "cn";
import { Eye, EyeOff } from "lucide-react";
import { type ComponentProps, type ReactNode, useState } from "react";
import { Field, type FieldProps } from "../field";
import { iconProps } from "../icons";
import { WaterButton } from "../water-button";

export interface WaterInputProps extends ComponentProps<"input"> {
	/** `lg` 是 52px 高的药丸，用在成页的表单里。 @default "md" */
	controlSize?: "md" | "lg";
	/** 框里右端的按钮，例如「发给我」。 */
	end?: ReactNode;
}

/** 新外观的输入框。名称用 `<label>` 或 `aria-label` 给出，出错时传 `aria-invalid`。 */
export function WaterInput({ className, controlSize = "md", end, ...props }: WaterInputProps) {
	const input = (
		<input
			data-slot="water-input"
			className={cn(
				"v-water-input",
				controlSize === "lg" && "v-water-input--lg",
				end && "v-water-input--ended",
				className,
			)}
			{...props}
		/>
	);
	if (!end) return input;
	return (
		<span className="v-water-input__frame">
			{input}
			<span className="v-water-input__end">{end}</span>
		</span>
	);
}

/** 密码输入框，右端可以看一眼写了什么。状态由 `aria-pressed` 表达，名称不变。 */
export function WaterPassword(props: Omit<WaterInputProps, "type" | "end">) {
	const [visible, setVisible] = useState(false);
	const Icon = visible ? EyeOff : Eye;
	return (
		<WaterInput
			{...props}
			type={visible ? "text" : "password"}
			autoCapitalize="off"
			spellCheck={false}
			end={
				<WaterButton
					type="button"
					variant="ghost"
					iconOnly
					aria-label="看一眼密码"
					aria-pressed={visible}
					onClick={() => setVisible((current) => !current)}
				>
					<Icon {...iconProps(20)} aria-hidden="true" />
				</WaterButton>
			}
		/>
	);
}

/** 名字在上、说明或错误在下的一项，配 `controlSize="lg"` 的输入框。接线规则与 `Field` 相同。 */
export function WaterField({ className, ...props }: FieldProps) {
	return <Field className={cn("v-water-field", className)} {...props} />;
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
