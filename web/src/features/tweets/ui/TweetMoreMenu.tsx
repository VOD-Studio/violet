import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
	WaterButton,
} from "@violet/ui";
import { Ellipsis, Trash2 } from "lucide-react";
import type { ReactNode } from "react";

/** 将来源管理和本站删除放在同一菜单中，危险动作单独分组。 */
export interface TweetMoreMenuProps {
	children?: ReactNode;
	dangerSlot?: ReactNode;
	disabled?: boolean;
	onDelete?: () => void;
}

export function TweetMoreMenu({ children, dangerSlot, disabled, onDelete }: TweetMoreMenuProps) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<WaterButton
					iconOnly
					variant="ghost"
					aria-label="更多推文操作"
					className="-my-1.5 -mr-2 shrink-0 text-muted-foreground"
					onClick={(event) => event.stopPropagation()}
				>
					<Ellipsis />
				</WaterButton>
			</DropdownMenuTrigger>
			<DropdownMenuContent
				align="end"
				onClick={(event) => event.stopPropagation()}
				onKeyDown={(event) => event.stopPropagation()}
			>
				{children}
				{children && (dangerSlot || onDelete) && <DropdownMenuSeparator />}
				{dangerSlot}
				{onDelete && (
					<DropdownMenuItem
						variant="destructive"
						disabled={disabled}
						onSelect={onDelete}
						className="min-h-11"
					>
						<Trash2 className="size-4" />
						删除推文
					</DropdownMenuItem>
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
