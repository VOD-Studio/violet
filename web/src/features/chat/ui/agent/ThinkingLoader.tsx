import { cn } from "cn";
import type { ReactNode } from "react";

interface Loader {
	/** 想得久了配在旁边的话。 */
	label: string;
	art: ReactNode;
}

const PETALS = [0, 60, 120, 180, 240, 300];
const PAWS = [
	{ x: 6, y: 19, turn: 28 },
	{ x: 13, y: 15.5, turn: 34 },
	{ x: 10.5, y: 8.5, turn: 28 },
	{ x: 18, y: 5, turn: 34 },
];

/** 思考时轮换的小动画，24 × 24，动作写在 styles/agent.css。 */
export const THINKING_LOADERS: readonly Loader[] = [
	{
		label: "想法正在开花",
		art: (
			<g className="ld-bloom">
				{PETALS.map((turn, i) => (
					<g key={turn} transform={`rotate(${turn} 12 12)`}>
						<ellipse
							className="ag-fill ld-petal"
							style={{ animationDelay: `${i * -0.2}s` }}
							cx="12"
							cy="6.4"
							rx="2.5"
							ry="4.2"
						/>
					</g>
				))}
			</g>
		),
	},
	{
		label: "在脑子里蹦来蹦去",
		art: [5, 12, 19].map((x, i) => (
			<g key={x}>
				<ellipse
					className="ag-soft ld-shadow"
					style={{ animationDelay: `${i * 0.14}s` }}
					cx={x}
					cy="20.5"
					rx="2.6"
					ry=".9"
				/>
				<circle
					className="ag-fill ld-hop"
					style={{ animationDelay: `${i * 0.14}s` }}
					cx={x}
					cy="17"
					r="2.6"
				/>
			</g>
		)),
	},
	{
		label: "歪着头琢磨",
		art: (
			<g className="ld-fluff">
				<circle cx="12" cy="13" r="7.6" strokeWidth="2.4" strokeDasharray=".4 2.78" />
				<circle className="ag-soft" cx="12" cy="13" r="7.6" />
				<circle cx="12" cy="13" r="6.6" />
				<g className="ag-look">
					<circle className="ag-fill ag-blink" cx="9.5" cy="12.4" r="1.3" />
					<circle className="ag-fill ag-blink" cx="14.5" cy="12.4" r="1.3" />
				</g>
				<path strokeWidth="1.4" d="M11 15.4c.3.6.9.6 1 0 .1.6.7.6 1 0" />
			</g>
		),
	},
	{
		label: "游去深一点的地方找找",
		art: (
			<>
				<g className="ld-swim">
					<path
						className="ag-soft"
						d="M5.6 13c2-3.8 5-5.4 8.2-5.4 3.4 0 5.8 2.4 6.8 5.4-1 3-3.4 5.4-6.8 5.4-3.2 0-6.2-1.6-8.2-5.4Z"
					/>
					<path d="M5.6 13c2-3.8 5-5.4 8.2-5.4 3.4 0 5.8 2.4 6.8 5.4-1 3-3.4 5.4-6.8 5.4-3.2 0-6.2-1.6-8.2-5.4Z" />
					<path
						className="ag-soft ag-line ld-tail"
						d="M6.4 13 2 9.4c.5 2.4.5 4.8 0 7.2Z"
					/>
					<circle className="ag-fill" cx="16.4" cy="11.6" r="1.2" />
				</g>
				<circle className="ld-bubble" cx="21" cy="9" r="1.1" />
				<circle className="ld-bubble ag-last" cx="22" cy="10" r=".7" />
			</>
		),
	},
	{
		label: "把碎片拼起来",
		art: ["ld-tile-a", "ld-tile-b", "ld-tile-c"].map((name) => (
			<rect
				key={name}
				className={cn("ag-soft ag-line", name)}
				x="3.6"
				y="3.6"
				width="7.4"
				height="7.4"
				rx="2"
			/>
		)),
	},
	{
		label: "再等我一小会儿",
		art: (
			<g className="ld-turn">
				<path d="M6 3.6h12M6 20.4h12" />
				<path d="M7.4 3.6c0 4.8 3.6 5.4 3.6 8.4s-3.6 3.6-3.6 8.4M16.6 3.6c0 4.8-3.6 5.4-3.6 8.4s3.6 3.6 3.6 8.4" />
				<path className="ag-fill ld-sand-top" d="M8.8 7.4h6.4L12 11.4Z" />
				<path
					className="ag-fill ld-sand-bottom"
					d="M8.2 19.6c.4-2.4 2-3.8 3.8-3.8s3.4 1.4 3.8 3.8Z"
				/>
			</g>
		),
	},
	{
		label: "把线索连起来",
		art: (
			<>
				<path className="ld-trail" pathLength={1} d="m4 17 5-8.5 6 5 5-8.5" />
				{[
					[4, 17],
					[9, 8.5],
					[15, 13.5],
					[20, 5],
				].map(([x, y], i) => (
					<path
						key={x}
						className="ag-fill ld-star"
						style={{ animationDelay: `${i * 0.28}s` }}
						d={`M${x} ${y - 3}l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9Z`}
					/>
				))}
			</>
		),
	},
	{
		label: "泡杯茶慢慢想",
		art: (
			<>
				<path className="ag-soft" d="M4 11h13v4.5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5Z" />
				<path d="M4 11h13v4.5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5Zm13 1.4h1.6a2.3 2.3 0 0 1 0 4.6h-1.8" />
				{[7.4, 10.5, 13.6].map((x, i) => (
					<path
						key={x}
						className="ld-steam"
						style={{ animationDelay: `${i * -0.6}s` }}
						d={`M${x} 8.4c-1.2-1.4 1.2-2.2 0-3.8`}
					/>
				))}
			</>
		),
	},
	{
		label: "绕了一圈又想到一点",
		art: (
			<>
				<circle className="ag-soft" cx="12" cy="12" r="4.6" />
				<circle cx="12" cy="12" r="4.6" />
				<g transform="rotate(-24 12 12)">
					<ellipse
						strokeWidth="1.2"
						className="ld-ring"
						cx="12"
						cy="12"
						rx="10"
						ry="3.6"
					/>
					<circle className="ag-fill ld-orbit" cx="0" cy="0" r="1.9" />
				</g>
			</>
		),
	},
	{
		label: "顺着脚印找过去",
		art: PAWS.map(({ x, y, turn }, i) => (
			<g key={y} transform={`translate(${x} ${y}) rotate(${turn}) scale(.5)`}>
				<g className="ag-fill ld-paw" style={{ animationDelay: `${i * 0.35}s` }}>
					<ellipse cx="0" cy="2" rx="4.2" ry="3.4" />
					<circle cx="-4.8" cy="-2" r="1.8" />
					<circle cx="-1.7" cy="-4.6" r="1.8" />
					<circle cx="1.7" cy="-4.6" r="1.8" />
					<circle cx="4.8" cy="-2" r="1.8" />
				</g>
			</g>
		)),
	},
];

export interface ThinkingLoaderProps {
	/** 第几个动画，超出时从头轮换。 */
	index: number;
	className?: string;
}

/** 思考中的小动画。换成下一个时轻轻弹出来，大小始终不变。 */
export function ThinkingLoader({ index, className }: ThinkingLoaderProps) {
	const at = index % THINKING_LOADERS.length;
	return (
		<svg
			key={at}
			viewBox="0 0 24 24"
			aria-hidden="true"
			data-running="true"
			className={cn("ag-icon ag-swap size-5 shrink-0", className)}
		>
			{THINKING_LOADERS[at].art}
		</svg>
	);
}
