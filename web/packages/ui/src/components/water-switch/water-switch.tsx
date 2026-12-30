import { cn } from "cn";
import { Switch as SwitchPrimitive } from "radix-ui";
import type { ComponentProps } from "react";

export type WaterSwitchProps = Omit<
	ComponentProps<typeof SwitchPrimitive.Root>,
	"asChild" | "children"
>;

/** 新外观的开关，点了立即生效。名称用 `<label>`、`aria-label` 或 `aria-labelledby` 给出。 */
export function WaterSwitch({ className, ...props }: WaterSwitchProps) {
	return (
		<SwitchPrimitive.Root
			data-slot="water-switch"
			className={cn("v-water-switch", className)}
			{...props}
		>
			<SwitchPrimitive.Thumb className="v-water-switch__thumb" />
		</SwitchPrimitive.Root>
	);
}
