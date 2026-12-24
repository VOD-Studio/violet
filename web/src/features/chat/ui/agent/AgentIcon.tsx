import { cn } from "cn";
import type { ReactNode } from "react";
import { agentTone } from "./tones";

/**
 * 每种步骤的图形，24 × 24。颜色只用所在色系的 `ag-base`、`ag-lite`、`ag-deep`、`ag-paper`，
 * 需要点缀时用 `ag-accent`；`ag-s-` 开头的给线条上色。其余 `ag-` 类名是进行中的动作，都写在 styles/agent.css。
 */
const SHAPES: Record<string, ReactNode> = {
	think: (
		<>
			<path
				className="ag-base"
				d="M6.9 16.8a4.5 4.5 0 0 1-.6-8.96 5.9 5.9 0 0 1 11.4-.3 4.65 4.65 0 0 1-.4 9.26Z"
			/>
			<circle className="ag-paper ag-hop" cx="8.2" cy="11.4" r="1.2" />
			<circle className="ag-paper ag-hop ag-later" cx="12" cy="11.4" r="1.2" />
			<circle className="ag-paper ag-hop ag-last" cx="15.8" cy="11.4" r="1.2" />
			<circle className="ag-base" cx="6.6" cy="19.6" r="1.6" />
			<circle className="ag-lite" cx="3.7" cy="21.9" r="1" />
		</>
	),
	search: (
		<g className="ag-roam">
			<path className="ag-s-deep" strokeWidth="3.4" d="m15.8 15.8 4.2 4.2" />
			<circle className="ag-lite ag-s-base" strokeWidth="2.6" cx="10" cy="10" r="6.7" />
			<path className="ag-s-paper" strokeWidth="1.7" d="M6.9 9.6A3.4 3.4 0 0 1 9.6 6.9" />
		</g>
	),
	web: (
		<>
			<circle className="ag-base" cx="12" cy="12" r="9.2" />
			<path className="ag-s-lite" strokeWidth="1.4" d="M4.6 8.4h14.8M4.6 15.6h14.8" />
			<ellipse
				className="ag-s-paper ag-spin-y"
				strokeWidth="1.5"
				cx="12"
				cy="12"
				rx="4.2"
				ry="8.5"
			/>
		</>
	),
	read: (
		<>
			<path
				className="ag-lite"
				d="M12 6.2C9.6 4.3 6.2 3.9 2.6 4.6v13.2c3.6-.7 7-.3 9.4 1.6Z"
			/>
			<path
				className="ag-base"
				d="M12 6.2c2.4-1.9 5.8-2.3 9.4-1.6v13.2c-3.6-.7-7-.3-9.4 1.6Z"
			/>
			<path
				className="ag-s-deep"
				strokeWidth="1.4"
				d="M5.4 8.6c1.5-.1 2.8.1 4 .7M5.4 12.2c1.5-.1 2.8.1 4 .7"
			/>
			<path
				className="ag-s-paper"
				strokeWidth="1.4"
				d="M18.6 8.6c-1.5-.1-2.8.1-4 .7M18.6 12.2c-1.5-.1-2.8.1-4 .7"
			/>
			<path
				className="ag-deep ag-flip"
				d="M12 6.2c2.4-1.9 5.8-2.3 9.4-1.6v13.2c-3.6-.7-7-.3-9.4 1.6Z"
			/>
		</>
	),
	memory: (
		<>
			<svg x="0" y="0" width="24" height="12.4" viewBox="0 0 24 12.4" aria-hidden="true">
				<rect
					className="ag-accent ag-card-b"
					x="7.4"
					y="2.6"
					width="9.2"
					height="13"
					rx="2"
				/>
				<rect className="ag-lite ag-card-a" x="5" y="6.2" width="14" height="10" rx="2" />
			</svg>
			<path
				className="ag-base"
				d="M2.8 11.2h18.4v6.6a3.4 3.4 0 0 1-3.4 3.4H6.2a3.4 3.4 0 0 1-3.4-3.4Z"
			/>
			<path className="ag-s-paper" strokeWidth="2" d="M9.8 15.6h4.4" />
		</>
	),
	chat: (
		<>
			<path
				className="ag-lite ag-pop-b"
				d="M11 9h7.2a3.2 3.2 0 0 1 3.2 3.2v3.2a3.2 3.2 0 0 1-1.8 2.9v3.1l-3.6-2.8h-5a3.2 3.2 0 0 1-3.2-3.2v-3.2A3.2 3.2 0 0 1 11 9Z"
			/>
			<g className="ag-pop-a">
				<path
					className="ag-base"
					d="M6 2.8h8.2a3.4 3.4 0 0 1 3.4 3.4v3.4a3.4 3.4 0 0 1-3.4 3.4H9.4l-4 3.2v-3.3a3.4 3.4 0 0 1-2.8-3.3V6.2A3.4 3.4 0 0 1 6 2.8Z"
				/>
				<circle className="ag-paper" cx="6.7" cy="7.9" r="1.15" />
				<circle className="ag-paper" cx="10.1" cy="7.9" r="1.15" />
				<circle className="ag-paper" cx="13.5" cy="7.9" r="1.15" />
			</g>
		</>
	),
	file: (
		<>
			<path
				className="ag-base"
				d="M7.2 2.4h6.6L19.8 8.4v10a3.2 3.2 0 0 1-3.2 3.2H7.2A3.2 3.2 0 0 1 4 18.4V5.6a3.2 3.2 0 0 1 3.2-3.2Z"
			/>
			<path className="ag-lite" d="m13.8 2.4 6 6h-3.6a2.4 2.4 0 0 1-2.4-2.4Z" />
			<path className="ag-s-paper ag-draw" strokeWidth="1.8" pathLength={1} d="M8 12.6h7.8" />
			<path
				className="ag-s-paper ag-draw ag-later"
				strokeWidth="1.8"
				pathLength={1}
				d="M8 16.6h4.6"
			/>
		</>
	),
	list: (
		<>
			<rect className="ag-base" x="2.8" y="2.8" width="18.4" height="18.4" rx="5" />
			<g className="ag-s-paper" strokeWidth="1.9">
				<path className="ag-draw" pathLength={1} d="m6.4 8.6 1.5 1.5 2.5-2.9" />
				<path className="ag-draw ag-later" pathLength={1} d="m6.4 15 1.5 1.5 2.5-2.9" />
			</g>
			<path className="ag-s-lite" strokeWidth="1.9" d="M13.4 8.8h4.2M13.4 15.2h4.2" />
		</>
	),
	time: (
		<g className="ag-ring">
			<path className="ag-s-deep" strokeWidth="3" d="M4.6 5.4 6.4 3.9M19.4 5.4l-1.8-1.5" />
			<circle className="ag-base" cx="12" cy="13" r="8.6" />
			<circle className="ag-paper" cx="12" cy="13" r="5.9" />
			<path className="ag-s-deep ag-minute" strokeWidth="1.8" d="M12 13V9.4" />
			<path className="ag-s-deep ag-hour" strokeWidth="1.8" d="M12 13h2.6" />
		</g>
	),
	usage: (
		<>
			<rect className="ag-lite ag-bar" x="2.8" y="11.6" width="5" height="9.4" rx="1.8" />
			<rect
				className="ag-base ag-bar ag-later"
				x="9.5"
				y="3"
				width="5"
				height="18"
				rx="1.8"
			/>
			<rect
				className="ag-deep ag-bar ag-last"
				x="16.2"
				y="7.6"
				width="5"
				height="13.4"
				rx="1.8"
			/>
		</>
	),
	image: (
		<>
			<rect className="ag-lite" x="2.4" y="3.6" width="19.2" height="16.8" rx="4.4" />
			<circle className="ag-accent ag-sun" cx="8" cy="8.8" r="2.3" />
			<path
				className="ag-base"
				d="M2.4 15.6 6.8 12a2 2 0 0 1 2.6.1l3.4 3.1 2.6-2.7a2 2 0 0 1 2.9 0l3.3 3.5a4.4 4.4 0 0 1-4.4 4.4H6.8A4.4 4.4 0 0 1 2.4 16Z"
			/>
		</>
	),
	music: (
		<>
			<g className="ag-swing">
				<path className="ag-s-base" strokeWidth="2.4" d="M9.2 17.6V8M19.2 5v10.4" />
				<path
					className="ag-base ag-s-base"
					strokeWidth="1.4"
					d="m8.7 6 11-2.6v2.8l-11 2.6Z"
				/>
				<ellipse className="ag-deep" cx="6.5" cy="17.8" rx="3.7" ry="3.1" />
				<ellipse className="ag-deep" cx="16.5" cy="15.6" rx="3.7" ry="3.1" />
			</g>
			<g className="ag-float">
				<circle className="ag-accent" cx="21.2" cy="5" r="1.5" />
			</g>
			<g className="ag-float ag-later">
				<circle className="ag-lite" cx="3.4" cy="8.6" r="1.5" />
			</g>
		</>
	),
	voice: (
		<g strokeWidth="2.9">
			<path className="ag-s-lite ag-wave" d="M3.4 10.4v3.2" />
			<path className="ag-s-base ag-wave" d="M7.7 7.2v9.6" />
			<path className="ag-s-deep ag-wave" d="M12 3.8v16.4" />
			<path className="ag-s-base ag-wave" d="M16.3 7.2v9.6" />
			<path className="ag-s-lite ag-wave" d="M20.6 10.4v3.2" />
		</g>
	),
	write: (
		<>
			<path className="ag-s-lite ag-draw" strokeWidth="2.2" pathLength={1} d="M13.4 20.6h7" />
			<g className="ag-scribble">
				<g transform="rotate(45 12 12)">
					<path
						className="ag-accent"
						d="M9 3.6V2.4A2.4 2.4 0 0 1 11.4 0h1.2A2.4 2.4 0 0 1 15 2.4v1.2Z"
					/>
					<path className="ag-base" d="M9 5h6v11.6H9Z" />
					<path className="ag-deep" d="M13 5h2v11.6h-2Z" />
					<path className="ag-lite" d="M9 16.6h6l-2.3 5a.8.8 0 0 1-1.4 0Z" />
					<path className="ag-deep" d="M10.5 19.8h3l-.8 1.8a.8.8 0 0 1-1.4 0Z" />
				</g>
			</g>
		</>
	),
	agent: (
		<>
			<path className="ag-s-deep" strokeWidth="2.6" d="M2.6 12.4v3.2M21.4 12.4v3.2" />
			<path className="ag-s-deep" strokeWidth="1.8" d="M12 7.4V4.6" />
			<circle className="ag-accent ag-beat" cx="12" cy="3.4" r="2" />
			<rect className="ag-base" x="4.2" y="6.8" width="15.6" height="14" rx="5" />
			<rect className="ag-paper" x="6.9" y="9.8" width="10.2" height="7.2" rx="3.6" />
			<g className="ag-look">
				<circle className="ag-deep ag-blink" cx="10" cy="13.4" r="1.35" />
				<circle className="ag-deep ag-blink" cx="14" cy="13.4" r="1.35" />
			</g>
		</>
	),
	tool: (
		<>
			<rect className="ag-base" x="2.8" y="2.8" width="8.2" height="8.2" rx="2.6" />
			<circle className="ag-accent" cx="17.1" cy="6.9" r="4.1" />
			<rect className="ag-lite" x="2.8" y="13" width="8.2" height="8.2" rx="2.6" />
			<rect className="ag-base" x="13" y="13" width="8.2" height="8.2" rx="2.6" />
		</>
	),
	failed: (
		<>
			<circle className="ag-base" cx="12" cy="12" r="9.2" />
			<path
				className="ag-s-paper"
				strokeWidth="1.8"
				d="m7.4 8.6 2.6 2.6m0-2.6-2.6 2.6m6.6-2.6 2.6 2.6m0-2.6-2.6 2.6M9 16.6c1.8-1.6 4.2-1.6 6 0"
			/>
		</>
	),
};

export interface AgentIconProps {
	/** 步骤的图标名，或 `think`、`failed`；不认识的按普通工具显示。 */
	name?: string;
	/** 正在做，图标会动。 */
	running?: boolean;
	className?: string;
}

/** 生成过程里一步的图标：进行中各有各的动作，停下后是静止的样子。 */
export function AgentIcon({ name = "", running = false, className }: AgentIconProps) {
	return (
		<svg
			viewBox="0 0 24 24"
			aria-hidden="true"
			data-running={running || undefined}
			className={cn("ag-icon size-5 shrink-0", agentTone(name), className)}
		>
			{Object.hasOwn(SHAPES, name) ? SHAPES[name] : SHAPES.tool}
		</svg>
	);
}
