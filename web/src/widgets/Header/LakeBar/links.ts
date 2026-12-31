import type { LucideIcon } from "lucide-react";
import {
	Archive,
	BookHeart,
	BookOpen,
	FileText,
	FolderKanban,
	History,
	Images,
	Library,
	MessageCircle,
	NotebookText,
	PenTool,
	Sparkles,
	SquareKanban,
	SquarePen,
	Users,
} from "lucide-react";

export interface BarLink {
	label: string;
	to: string;
	icon: LucideIcon;
	description?: string;
}

/** 顶栏上直接看得见的几项，窄屏放在菜单最前面。 */
export const MAIN_LINKS: readonly BarLink[] = [
	{ label: "文章", to: "/blog", icon: FileText },
	{ label: "手记", to: "/notes", icon: NotebookText },
	{ label: "推文", to: "/tweets", icon: Sparkles },
	{ label: "图集", to: "/galleries", icon: Images },
	{ label: "聊天", to: "/chat", icon: MessageCircle },
];

export const MORE_LINKS: readonly BarLink[] = [
	{ label: "系列", to: "/blog/series", icon: Library, description: "按顺序读" },
	{ label: "归档", to: "/blog/archive", icon: Archive, description: "按月份找" },
	{ label: "项目", to: "/projects", icon: FolderKanban, description: "在做的东西和文档" },
	{ label: "莫芙日记", to: "/diary", icon: BookHeart, description: "机器人每天写一篇" },
	{ label: "日志", to: "/changelog", icon: History, description: "这个站改了什么" },
	{ label: "友链", to: "/friends", icon: Users, description: "常去的朋友" },
	{ label: "关于", to: "/about", icon: BookOpen, description: "这个站和我" },
	{
		label: "编辑器手册",
		to: "/projects/violet/docs/editor",
		icon: SquarePen,
		description: "写文章能用的语法",
	},
	{
		label: "看板",
		to: "/projects/kanban/docs",
		icon: SquareKanban,
		description: "试玩和接入文档",
	},
	{
		label: "手绘",
		to: "/projects/inkline/docs",
		icon: PenTool,
		description: "画一幅，导出成动画",
	},
];
