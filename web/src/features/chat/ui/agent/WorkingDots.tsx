import { cn } from "cn";
import { useEffect, useState } from "react";
import { agentTone } from "./tones";

type Formation = "orbit" | "swap" | "wave";

/** 排好的四个点，坐标以中心为原点。`swap` 的四个点依次转过 0、180、90、270 度。 */
const TURNS = [0, 180, 90, 270];
const ROW = [-7.5, -2.5, 2.5, 7.5];

/** 换阵形前先聚成一点的时间，与 agent.css 里的 wd-gather 一致。 */
const GATHER_MS = 180;

function formationOf(icon: string): Formation {
	if (icon === "think") return "orbit";
	return icon === "voice" || icon === "music" ? "wave" : "swap";
}

export interface WorkingDotsProps {
	/** 正在做的事的图标名，思考时为 `think`。 */
	icon?: string;
	className?: string;
}

/** 正在做事的几个小点：想的时候绕着转，用工具时换位置，出声时上下起伏。换一件事时先聚拢再散开。 */
export function WorkingDots({ icon = "", className }: WorkingDotsProps) {
	const wanted = formationOf(icon);
	const [shown, setShown] = useState(wanted);
	const leaving = wanted !== shown;
	useEffect(() => {
		if (!leaving) return;
		const timer = window.setTimeout(() => setShown(wanted), GATHER_MS);
		return () => window.clearTimeout(timer);
	}, [leaving, wanted]);
	return (
		<svg
			viewBox="-12 -12 24 24"
			aria-hidden="true"
			data-running="true"
			className={cn(
				"size-5 shrink-0 fill-current transition-colors duration-300 motion-reduce:transition-none",
				agentTone(icon),
				className,
			)}
		>
			<g key={shown} className={leaving ? "wd-gather" : "wd-spread"}>
				{shown === "orbit" && (
					<g className="wd-tilt">
						{[0, 1, 2].map((i) => (
							<circle key={i} r="2" className={`wd-orbit wd-orbit-${i}`} />
						))}
					</g>
				)}
				{shown === "swap" &&
					TURNS.map((turn, i) => (
						<g key={turn} transform={`rotate(${turn})`}>
							<circle r="2.2" className={cn("wd-swap", i > 1 && "wd-later")} />
						</g>
					))}
				{shown === "wave" &&
					ROW.map((x, i) => (
						<g key={x} transform={`translate(${x} 0)`}>
							<circle
								r="1.9"
								className="wd-wave"
								style={{ animationDelay: `${i * 0.12}s` }}
							/>
						</g>
					))}
			</g>
		</svg>
	);
}
