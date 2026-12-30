import { cn } from "cn";
import {
	ContextMenu as ContextMenuPrimitive,
	DropdownMenu as DropdownMenuPrimitive,
} from "radix-ui";
import type { ComponentProps } from "react";
import { typeaheadValue } from "../../lib/menu-parts";

type ItemProps = ComponentProps<typeof DropdownMenuPrimitive.Item>;

export interface WaterMenuItemProps extends ItemProps {
	/** 删除、退出一类收不回来的动作。 */
	danger?: boolean;
}

const itemProps = ({ className, danger, textValue, children, ...props }: WaterMenuItemProps) => ({
	...props,
	"data-danger": danger ? "" : undefined,
	className: cn("v-water-menu__item", className),
	// 汉字按拼音首字母跳转
	textValue: typeaheadValue(textValue, children),
	children,
});

/** 点按钮打开的一列动作，新外观。 */
export function WaterMenu(props: ComponentProps<typeof DropdownMenuPrimitive.Root>) {
	return <DropdownMenuPrimitive.Root {...props} />;
}

export function WaterMenuTrigger(props: ComponentProps<typeof DropdownMenuPrimitive.Trigger>) {
	return <DropdownMenuPrimitive.Trigger data-slot="water-menu-trigger" {...props} />;
}

/** 面板挂到 body；用了局部配色的页面把配色类名传给 `className`。 */
export function WaterMenuContent({
	className,
	sideOffset = 8,
	collisionPadding = 8,
	loop = true,
	...props
}: ComponentProps<typeof DropdownMenuPrimitive.Content>) {
	return (
		<DropdownMenuPrimitive.Portal>
			<DropdownMenuPrimitive.Content
				data-slot="water-menu"
				sideOffset={sideOffset}
				collisionPadding={collisionPadding}
				loop={loop}
				className={cn("v-water-menu v-water-menu--floating", className)}
				{...props}
			/>
		</DropdownMenuPrimitive.Portal>
	);
}

export function WaterMenuItem(props: WaterMenuItemProps) {
	return <DropdownMenuPrimitive.Item data-slot="water-menu-item" {...itemProps(props)} />;
}

/** 右键或长按打开的一列动作，外观与 WaterMenu 相同。 */
export function WaterContextMenu(props: ComponentProps<typeof ContextMenuPrimitive.Root>) {
	return <ContextMenuPrimitive.Root {...props} />;
}

/** 菜单打开期间触发元素带 `data-state="open"`。 */
export function WaterContextMenuTrigger(
	props: ComponentProps<typeof ContextMenuPrimitive.Trigger>,
) {
	return <ContextMenuPrimitive.Trigger data-slot="water-context-menu-trigger" {...props} />;
}

export function WaterContextMenuContent({
	className,
	collisionPadding = 8,
	loop = true,
	...props
}: ComponentProps<typeof ContextMenuPrimitive.Content>) {
	return (
		<ContextMenuPrimitive.Portal>
			<ContextMenuPrimitive.Content
				data-slot="water-menu"
				collisionPadding={collisionPadding}
				loop={loop}
				className={cn("v-water-menu v-water-menu--floating", className)}
				{...props}
			/>
		</ContextMenuPrimitive.Portal>
	);
}

export function WaterContextMenuItem(props: WaterMenuItemProps) {
	return <ContextMenuPrimitive.Item data-slot="water-menu-item" {...itemProps(props)} />;
}
