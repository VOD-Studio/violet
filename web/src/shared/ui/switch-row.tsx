import { WaterSwitch } from "@violet/ui";
import { cn } from "cn";
import { type ReactNode, useId } from "react";

export interface SwitchRowProps {
	/** 写在左边的图标。 */
	icon?: ReactNode;
	title: string;
	/** 补一句打开或关掉以后会怎样。 */
	detail?: string;
	checked: boolean;
	disabled?: boolean;
	className?: string;
	onCheckedChange: (checked: boolean) => void;
}

/** 一行设置：左边写清楚是什么，右边开关，点了立即生效。整行都能点。 */
export function SwitchRow({
	icon,
	title,
	detail,
	checked,
	disabled = false,
	className,
	onCheckedChange,
}: SwitchRowProps) {
	const id = useId();
	return (
		<div className={cn("flex min-h-13.5 items-center gap-3", className)}>
			{icon}
			<label
				htmlFor={id}
				className={cn("flex-1 py-1.5 text-left font-medium", disabled && "opacity-50")}
			>
				{title}
				{detail && (
					<span
						id={`${id}-detail`}
						className="block text-[13px]/snug font-normal text-muted-foreground"
					>
						{detail}
					</span>
				)}
			</label>
			<WaterSwitch
				id={id}
				aria-label={title}
				aria-describedby={detail ? `${id}-detail` : undefined}
				checked={checked}
				disabled={disabled}
				onCheckedChange={onCheckedChange}
			/>
		</div>
	);
}
