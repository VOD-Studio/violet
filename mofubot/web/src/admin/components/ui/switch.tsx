import { Switch as SwitchPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "../../lib/utils.ts";

function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
	return (
		<SwitchPrimitive.Root
			data-slot="switch"
			className={cn(
				"group/switch inline-flex h-7 w-12.5 shrink-0 items-center rounded-full bg-(--off-switch) p-0.75 transition-colors duration-250 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-accent",
				className,
			)}
			{...props}
		>
			<SwitchPrimitive.Thumb
				data-slot="switch-thumb"
				className="pointer-events-none grid size-5.5 place-items-center rounded-full bg-white text-(--off-switch) shadow-[0_2px_4px_rgb(67_53_95/0.28)] transition-[transform,scale,color] duration-400 ease-spring group-active/switch:scale-88 data-[state=checked]:translate-x-5.5 data-[state=checked]:rotate-360 data-[state=checked]:text-accent"
			>
				<svg viewBox="0 0 64 64" className="size-3" fill="currentColor" aria-hidden="true">
					<path d="M32 57C12 44 5 34 5 23A14 14 0 0 1 32 17A14 14 0 0 1 59 23C59 34 52 44 32 57Z" />
				</svg>
			</SwitchPrimitive.Thumb>
		</SwitchPrimitive.Root>
	);
}

export { Switch };
