import { iconProps } from "@violet/ui";
import { cn } from "cn";
import {
	AlarmClock,
	Archive,
	BookOpen,
	Bot,
	ChartColumn,
	FileText,
	Globe,
	Lightbulb,
	ListChecks,
	type LucideIcon,
	MessagesSquare,
	PenLine,
	Search,
	Wrench,
} from "lucide-react";
import type { ReactNode } from "react";

/** 过程里的步骤，单色线条，跟随文字颜色。 */
const LINES: Record<string, LucideIcon> = {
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
	tool: Wrench,
};

/**
 * 做出来给人看、给人听的东西和没做成，用彩色图形，24 × 24。颜色只用所在色系的 `ag-base`、`ag-lite`、`ag-deep`、
 * `ag-paper`，需要点缀时用 `ag-accent`；`ag-s-` 开头的给线条上色。都写在 styles/agent.css。
 */
const SHAPES: Record<string, { tone: string; shape: ReactNode }> = {
	image: {
		tone: "ag-green",
		shape: (
			<>
				<rect className="ag-lite" x="2.4" y="3.6" width="19.2" height="16.8" rx="4.4" />
				<circle className="ag-accent" cx="8" cy="8.8" r="2.3" />
				<path
					className="ag-base"
					d="M2.4 15.6 6.8 12a2 2 0 0 1 2.6.1l3.4 3.1 2.6-2.7a2 2 0 0 1 2.9 0l3.3 3.5a4.4 4.4 0 0 1-4.4 4.4H6.8A4.4 4.4 0 0 1 2.4 16Z"
				/>
			</>
		),
	},
	voice: {
		tone: "ag-teal",
		shape: (
			<g strokeWidth="2.9">
				<path className="ag-s-lite" d="M3.4 10.4v3.2" />
				<path className="ag-s-base" d="M7.7 7.2v9.6" />
				<path className="ag-s-deep" d="M12 3.8v16.4" />
				<path className="ag-s-base" d="M16.3 7.2v9.6" />
				<path className="ag-s-lite" d="M20.6 10.4v3.2" />
			</g>
		),
	},
	music: {
		tone: "ag-pink",
		shape: (
			<>
				<path className="ag-s-base" strokeWidth="2.4" d="M9.2 17.6V8M19.2 5v10.4" />
				<path
					className="ag-base ag-s-base"
					strokeWidth="1.4"
					d="m8.7 6 11-2.6v2.8l-11 2.6Z"
				/>
				<ellipse className="ag-deep" cx="6.5" cy="17.8" rx="3.7" ry="3.1" />
				<ellipse className="ag-deep" cx="16.5" cy="15.6" rx="3.7" ry="3.1" />
			</>
		),
	},
	failed: {
		tone: "ag-coral",
		shape: (
			<>
				<circle className="ag-base" cx="12" cy="12" r="9.2" />
				<path
					className="ag-s-paper"
					strokeWidth="1.8"
					d="m7.4 8.6 2.6 2.6m0-2.6-2.6 2.6m6.6-2.6 2.6 2.6m0-2.6-2.6 2.6M9 16.6c1.8-1.6 4.2-1.6 6 0"
				/>
			</>
		),
	},
};

export interface AgentIconProps {
	/** 步骤的图标名，或 `think`、`failed`；不认识的按普通工具显示。 */
	name?: string;
	className?: string;
}

/** 做完的一步的图标。正在做的用 `WorkingDots`。 */
export function AgentIcon({ name = "", className }: AgentIconProps) {
	if (Object.hasOwn(SHAPES, name)) {
		const { tone, shape } = SHAPES[name];
		return (
			<svg
				viewBox="0 0 24 24"
				aria-hidden="true"
				className={cn("ag-icon size-4 shrink-0", tone, className)}
			>
				{shape}
			</svg>
		);
	}
	const Line = Object.hasOwn(LINES, name) ? LINES[name] : Wrench;
	return <Line {...iconProps(16, cn("shrink-0", className))} aria-hidden />;
}
