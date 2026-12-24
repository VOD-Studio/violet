import { Switch as SwitchPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "../../lib/utils.ts";

/** busy 时滑块里的爱心换成转圈，点了也不会再变 */
function Switch({ className, busy, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root> & { busy?: boolean }) {
	return (
		<SwitchPrimitive.Root
			data-slot="switch"
			aria-busy={busy}
			className={cn(
				"group/switch inline-flex h-7 w-12.5 shrink-0 items-center rounded-full bg-(--off-switch) p-0.75 transition-colors duration-250 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-accent",
				className,
			)}
			{...props}
		>
			<SwitchPrimitive.Thumb
				data-slot="switch-thumb"
				className="pointer-events-none grid size-5.5 place-items-center *:col-start-1 *:row-start-1 *:transition-[opacity,scale] *:duration-200 rounded-full bg-white text-(--off-switch) group-aria-busy/switch:text-plum/60 shadow-[0_2px_4px_rgb(67_53_95/0.28)] transition-[translate,rotate,scale,color] duration-400 ease-spring group-active/switch:scale-88 data-[state=checked]:translate-x-5.5 data-[state=checked]:rotate-360 data-[state=checked]:text-accent group-aria-busy/switch:data-[state=checked]:text-accent"
			>
				<svg
					viewBox="0 0 64 64"
					className="size-3 group-aria-busy/switch:scale-50 group-aria-busy/switch:opacity-0 group-aria-busy/switch:delay-150"
					fill="currentColor"
					aria-hidden="true"
				>
					<path d="M32 57C12 44 5 34 5 23A14 14 0 0 1 32 17A14 14 0 0 1 59 23C59 34 52 44 32 57Z" />
				</svg>
				<span
					aria-hidden="true"
					className="spinner size-4! scale-50 opacity-0 group-aria-busy/switch:scale-100 group-aria-busy/switch:opacity-100 group-aria-busy/switch:delay-150"
				/>
			</SwitchPrimitive.Thumb>
		</SwitchPrimitive.Root>
	);
}

export { Switch };
