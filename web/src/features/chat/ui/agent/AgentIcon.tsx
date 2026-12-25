import { iconProps } from "@violet/ui";
import { cn } from "cn";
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
	className?: string;
}

/** 做完的一步的图标，跟随文字颜色，没做成时用警示色。正在做的用 `WorkingDots`。 */
export function AgentIcon({ name = "", className }: AgentIconProps) {
	const Icon = Object.hasOwn(ICONS, name) ? ICONS[name] : Wrench;
	return (
		<Icon
			{...iconProps(16, cn("shrink-0", name === "failed" && "text-destructive", className))}
			aria-hidden
		/>
	);
}
