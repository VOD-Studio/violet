import { cn } from "cn";
import type { ReactNode } from "react";

/** 每种步骤的图形，24 × 24。带 `ag-` 类名的部分在进行中时动，动作写在 styles/agent.css。 */
const SHAPES: Record<string, ReactNode> = {
	think: (
		<>
			<path
				className="ag-soft"
				d="M7.4 16a4 4 0 0 1-.5-7.96A5.3 5.3 0 0 1 17 7.5 4.3 4.3 0 0 1 17 16Z"
			/>
			<path d="M7.4 16a4 4 0 0 1-.5-7.96A5.3 5.3 0 0 1 17 7.5 4.3 4.3 0 0 1 17 16Z" />
			<circle className="ag-fill" cx="7" cy="19.2" r="1.3" />
			<circle className="ag-fill" cx="4" cy="21.4" r=".8" />
		</>
	),
	search: (
		<g className="ag-roam">
			<path strokeWidth="2.4" d="m15 15 4.6 4.6" />
			<circle className="ag-soft" cx="10.5" cy="10.5" r="6.2" />
			<circle cx="10.5" cy="10.5" r="6.2" />
			<g className="ag-blink">
				<circle className="ag-fill ag-look" cx="10.5" cy="10.5" r="2" />
			</g>
		</g>
	),
	web: (
		<>
			<circle className="ag-soft" cx="12" cy="12" r="7.6" />
			<circle cx="12" cy="12" r="7.6" />
			<path d="M4.4 12h15.2" />
			<ellipse className="ag-spin-y" cx="12" cy="12" rx="3.6" ry="7.6" />
			<circle className="ag-fill ag-moon" cx="21.6" cy="12" r="1.5" />
		</>
	),
	read: (
		<>
			<path className="ag-soft" d="M12 7.6c-2-1.5-5-2-8.4-1.6v11.8c3.4-.4 6.4.1 8.4 1.6" />
			<path d="M12 7.6c-2-1.5-5-2-8.4-1.6v11.8c3.4-.4 6.4.1 8.4 1.6 2-1.5 5-2 8.4-1.6V6c-3.4-.4-6.4.1-8.4 1.6Zm0 0v11.8" />
			<path
				className="ag-soft ag-line ag-flip"
				d="M12 7.6C14 6.1 17 5.6 20.4 6v11.8c-3.4-.4-6.4.1-8.4 1.6Z"
			/>
		</>
	),
	memory: (
		<>
			<svg x="0" y="0" width="24" height="12" viewBox="0 0 24 12" aria-hidden="true">
				<path
					className="ag-card-b"
					d="M8.6 14V6.2A1.4 1.4 0 0 1 10 4.8h7.4a1.4 1.4 0 0 1 1.4 1.4V14"
				/>
				<path
					className="ag-card-a"
					d="M5.4 14V8.8a1.4 1.4 0 0 1 1.4-1.4h7.6a1.4 1.4 0 0 1 1.4 1.4V14"
				/>
			</svg>
			<path className="ag-soft" d="M3.4 12h17.2v6.2a2 2 0 0 1-2 2H5.4a2 2 0 0 1-2-2Z" />
			<path d="M3.4 12h17.2v6.2a2 2 0 0 1-2 2H5.4a2 2 0 0 1-2-2Zm6.4 3.8h4.4" />
		</>
	),
	chat: (
		<>
			<g className="ag-pop-a">
				<path
					className="ag-soft"
					d="M3 6.4A2.4 2.4 0 0 1 5.4 4h7.2A2.4 2.4 0 0 1 15 6.4v3.2a2.4 2.4 0 0 1-2.4 2.4H8.4L5.4 14.4V12A2.4 2.4 0 0 1 3 9.6Z"
				/>
				<path d="M3 6.4A2.4 2.4 0 0 1 5.4 4h7.2A2.4 2.4 0 0 1 15 6.4v3.2a2.4 2.4 0 0 1-2.4 2.4H8.4L5.4 14.4V12A2.4 2.4 0 0 1 3 9.6Z" />
			</g>
			<path
				className="ag-pop-b"
				d="M18 9.4h.6a2.4 2.4 0 0 1 2.4 2.4v3a2.4 2.4 0 0 1-2.4 2.4v2.4l-3-2.4h-3.2a2.4 2.4 0 0 1-2.4-2.2"
			/>
		</>
	),
	file: (
		<>
			<path
				className="ag-soft"
				d="M13.4 3.4H7a2 2 0 0 0-2 2v13.2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9Z"
			/>
			<path d="M13.4 3.4H7a2 2 0 0 0-2 2v13.2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9Zm0 0V9H19" />
			<path className="ag-draw" pathLength={1} d="M8.6 13h6.8" />
			<path className="ag-draw ag-later" pathLength={1} d="M8.6 16.6h4.4" />
		</>
	),
	list: (
		<>
			<path d="M11.4 6.4h8.8M11.4 12h8.8M11.4 17.6h8.8" />
			<path className="ag-draw" pathLength={1} d="m3.8 6.4 1.6 1.6L8 5" />
			<path className="ag-draw ag-later" pathLength={1} d="m3.8 12 1.6 1.6L8 10.6" />
			<path className="ag-draw ag-last" pathLength={1} d="m3.8 17.6 1.6 1.6L8 16.2" />
		</>
	),
	time: (
		<g className="ag-ring">
			<path strokeWidth="2.2" d="M4.8 5.8 6.6 4.2M19.2 5.8l-1.8-1.6" />
			<circle className="ag-soft" cx="12" cy="13" r="7.4" />
			<circle cx="12" cy="13" r="7.4" />
			<path className="ag-minute" d="M12 13V8.4" />
			<path className="ag-hour" d="M12 13h3" />
		</g>
	),
	usage: (
		<>
			<path d="M3.4 20.4h17.2" />
			<rect
				className="ag-soft ag-line ag-bar"
				x="4.8"
				y="12"
				width="3.6"
				height="8.4"
				rx="1"
			/>
			<rect
				className="ag-soft ag-line ag-bar ag-later"
				x="10.2"
				y="6"
				width="3.6"
				height="14.4"
				rx="1"
			/>
			<rect
				className="ag-soft ag-line ag-bar ag-last"
				x="15.6"
				y="9.4"
				width="3.6"
				height="11"
				rx="1"
			/>
		</>
	),
	image: (
		<>
			<rect className="ag-soft" x="3.2" y="4.6" width="17.6" height="14.8" rx="2.6" />
			<rect x="3.2" y="4.6" width="17.6" height="14.8" rx="2.6" />
			<circle className="ag-fill ag-sun" cx="8.4" cy="9.4" r="1.8" />
			<path className="ag-draw" pathLength={1} d="m3.6 17 4.8-4.2 3 2.6 4-4.8 5 5" />
		</>
	),
	music: (
		<>
			<g className="ag-swing">
				<path strokeWidth="2" d="M8.8 17V6.6l9-2.2v10.4" />
				<ellipse className="ag-fill" cx="6.6" cy="17.2" rx="2.7" ry="2.2" />
				<ellipse className="ag-fill" cx="15.6" cy="15" rx="2.7" ry="2.2" />
			</g>
			<g className="ag-float">
				<path strokeWidth="1.4" d="M21.4 6.6V2.8" />
				<circle className="ag-fill" cx="20.4" cy="6.7" r="1.1" />
			</g>
			<g className="ag-float ag-later">
				<path strokeWidth="1.4" d="M4 9.6V5.8" />
				<circle className="ag-fill" cx="3" cy="9.7" r="1.1" />
			</g>
		</>
	),
	voice: (
		<g strokeWidth="2.4">
			<path className="ag-wave" d="M4 10.4v3.2" />
			<path className="ag-wave" d="M8 7v10" />
			<path className="ag-wave" d="M12 4v16" />
			<path className="ag-wave" d="M16 7.6v8.8" />
			<path className="ag-wave" d="M20 10.4v3.2" />
		</g>
	),
	write: (
		<>
			<g className="ag-scribble">
				<path className="ag-soft" d="m15 4 5 5L9 20l-5.4.6L4.2 15Z" />
				<path d="m15 4 5 5L9 20l-5.4.6.6-5.6ZM12.6 6.4l5 5" />
			</g>
			<path className="ag-draw" pathLength={1} d="M13 20.6h8" />
		</>
	),
	agent: (
		<>
			<path d="M12 7.6V5M2.6 12.6v3.2M21.4 12.6v3.2" />
			<circle className="ag-fill ag-beat" cx="12" cy="3.6" r="1.6" />
			<rect className="ag-soft" x="5" y="7.6" width="14" height="12" rx="4" />
			<rect x="5" y="7.6" width="14" height="12" rx="4" />
			<g className="ag-look">
				<circle className="ag-fill ag-blink" cx="9.4" cy="12.8" r="1.4" />
				<circle className="ag-fill ag-blink" cx="14.6" cy="12.8" r="1.4" />
			</g>
			<path d="M10.4 16.4c1 .7 2.2.7 3.2 0" />
		</>
	),
	tool: (
		<g className="ag-cog">
			<circle
				cx="12"
				cy="12"
				r="7.6"
				strokeWidth="3"
				strokeLinecap="butt"
				strokeDasharray="1 1"
				pathLength={16}
			/>
			<circle className="ag-soft" cx="12" cy="12" r="6" />
			<circle cx="12" cy="12" r="6" />
			<circle className="ag-fill" cx="12" cy="12" r="2" />
		</g>
	),
	failed: (
		<>
			<circle className="ag-soft" cx="12" cy="12" r="8.4" />
			<circle cx="12" cy="12" r="8.4" />
			<path d="m7.8 8.8 2.4 2.4m0-2.4-2.4 2.4m6-2.4 2.4 2.4m0-2.4-2.4 2.4M9 16.6c1.8-1.5 4.2-1.5 6 0" />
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
			className={cn("ag-icon size-5 shrink-0", className)}
		>
			{Object.hasOwn(SHAPES, name) ? SHAPES[name] : SHAPES.tool}
		</svg>
	);
}
