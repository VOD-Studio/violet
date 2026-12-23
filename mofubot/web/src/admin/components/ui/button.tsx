import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";
import { cn } from "../../lib/utils.ts";

const buttonVariants = cva(
	"shrink-0 items-center justify-center whitespace-nowrap font-cute font-medium text-lg/none focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
	{
		variants: {
			variant: {
				default: "press rounded-2xl bg-hot text-plum [--edge:var(--hot-edge)]",
				cool: "press rounded-2xl bg-cool [--edge:var(--cool-edge)]",
				danger: "press rounded-2xl bg-pink-deep text-bad [--edge:color-mix(in_srgb,var(--bad)_30%,var(--pink-deep))]",
				ghost: "rounded-2xl transition-colors hover:bg-field",
			},
			size: {
				default: "h-11 px-5 pb-0.75",
				icon: "size-11",
			},
		},
		compoundVariants: [
			{ variant: "ghost", size: "default", className: "px-3 pb-0" },
			{ variant: ["default", "cool", "danger"], size: "icon", className: "pb-0.75" },
		],
		defaultVariants: {
			variant: "default",
			size: "default",
		},
	},
);

function Button({
	className,
	variant = "default",
	size = "default",
	asChild = false,
	...props
}: React.ComponentProps<"button"> &
	VariantProps<typeof buttonVariants> & {
		asChild?: boolean;
	}) {
	const Comp = asChild ? Slot.Root : "button";

	return (
		<Comp
			data-slot="button"
			data-variant={variant}
			data-size={size}
			className={cn("inline-flex", buttonVariants({ variant, size, className }))}
			{...props}
		/>
	);
}

export { Button, buttonVariants };
