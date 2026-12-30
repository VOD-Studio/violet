import { iconProps } from "@violet/ui";
import {
	AlarmClock,
	Archive,
	AudioLines,
	BookOpen,
	ChartColumn,
	Diff,
	Droplet,
	Droplets,
	FileText,
	Globe,
	Image,
	ListChecks,
	ListTodo,
	type LucideIcon,
	MessagesSquare,
	Music,
	PenLine,
	Search,
	ShieldCheck,
	Terminal,
	Wrench,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
	think: Droplet,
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
	agent: Droplets,
	image: Image,
	music: Music,
	voice: AudioLines,
	run: Terminal,
	edit: Diff,
	plan: ListTodo,
	ask: ShieldCheck,
};

export interface AgentIconProps {
	/** 步骤的图标名，或 `think`；不认识的按普通工具显示。 */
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
