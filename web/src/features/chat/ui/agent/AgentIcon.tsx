import { iconProps } from "@violet/ui";
import {
	AlarmClock,
	Archive,
	AudioLines,
	BookOpen,
	Bot,
	ChartColumn,
	CircleAlert,
	FileText,
	Globe,
	Image,
	Lightbulb,
	ListChecks,
	type LucideIcon,
	MessagesSquare,
	Music,
	PenLine,
	Search,
	Wrench,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
	think: Lightbulb,
	search: Search,
	web: Globe,
	read: BookOpen,
	memory: Archive,
	chat: MessagesSquare,
	file: FileText,
	list: ListChecks,
	time: AlarmClock,
	usage: ChartColumn,
	write: PenLine,
	agent: Bot,
	image: Image,
	music: Music,
	voice: AudioLines,
	failed: CircleAlert,
};

export interface AgentIconProps {
	/** 步骤的图标名，或 `think`、`failed`；不认识的按普通工具显示。 */
	name?: string;
	/** 边长，像素。 */
	size?: 14 | 16 | 20;
	className?: string;
}

/** 一步的图标，跟随文字颜色。 */
export function AgentIcon({ name = "", size = 16, className }: AgentIconProps) {
	const Icon = Object.hasOwn(ICONS, name) ? ICONS[name] : Wrench;
	return <Icon {...iconProps(size, className)} aria-hidden />;
}
