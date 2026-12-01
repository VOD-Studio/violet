import { AppearanceToggle } from "@features/appearance";
import NotificationBell from "@features/notifications/ui/NotificationBell";
import { Link } from "@tanstack/react-router";
import {
	Button,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
	iconProps,
} from "@violet/ui";
import { useCommandUIStore } from "@widgets/CommandPalette/command-ui-store";
import { Feather, NotebookPen, Plus, Search, SquarePen } from "lucide-react";

/** 概览共用站点命令面板和外观设置；创建入口只指向当前账号可用的编辑面。 */
export function OverviewToolbar({ permissions }: { permissions: readonly string[] }) {
	const open = useCommandUIStore((state) => state.open);
	const all = permissions.includes("*");
	return (
		<div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
			<Button size="sm" variant="outline" onClick={open} aria-label="搜索与跳转">
				<Search {...iconProps(16)} />
				<span className="hidden sm:inline">搜索与跳转</span>
				<kbd className="hidden rounded bg-muted px-1 text-xs text-muted-foreground lg:inline">
					⌘K
				</kbd>
			</Button>
			<AppearanceToggle size="sm" />
			<NotificationBell />
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button size="sm" aria-label="新建">
						<Plus {...iconProps(16)} />
						<span className="hidden sm:inline">新建</span>
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" aria-label="新建">
					{(all || permissions.includes("post:create")) && (
						<DropdownMenuItem asChild>
							<Link to="/admin/posts/new">
								<SquarePen {...iconProps(16)} />
								写文章
							</Link>
						</DropdownMenuItem>
					)}
					{(all || permissions.includes("note:manage")) && (
						<DropdownMenuItem asChild>
							<Link to="/admin/notes/$id" params={{ id: "new" }}>
								<NotebookPen {...iconProps(16)} />
								记一条手记
							</Link>
						</DropdownMenuItem>
					)}
					<DropdownMenuItem asChild>
						<Link to="/tweets">
							<Feather {...iconProps(16)} />
							发推文
						</Link>
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}
