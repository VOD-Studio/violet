import { tv, type VariantProps } from "tailwind-variants/lite";

/** 新外观按钮的类名；`iconOnly` 时是正圆。 */
export const waterButtonVariants = tv({
	base: "v-water-button",
	variants: {
		variant: {
			solid: "v-water-button--solid",
			soft: "v-water-button--soft",
			ghost: "v-water-button--ghost",
			danger: "v-water-button--danger",
		},
		size: { sm: "v-water-button--sm", md: "v-water-button--md" },
		iconOnly: { true: "v-water-button--icon" },
	},
	defaultVariants: { variant: "solid", size: "md" },
});

export type WaterButtonVariantProps = VariantProps<typeof waterButtonVariants>;
