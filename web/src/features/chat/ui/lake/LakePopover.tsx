import { PopoverContent } from "@violet/ui";
import { cn } from "cn";
import type { ComponentProps } from "react";

/** 从触发器里长出来的水滴面板，配色和圆角跟着聊天走。放进 `@violet/ui` 的 `Popover`。 */
export function LakePopover({ className, ...props }: ComponentProps<typeof PopoverContent>) {
	return (
		<PopoverContent
			className={cn(
				"chat-lake v-water-menu v-water-menu--floating border-0 bg-popover",
				className,
			)}
			{...props}
		/>
	);
}
