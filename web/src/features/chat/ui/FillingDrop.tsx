import { cn } from "cn";
import { useId } from "react";

const DROP = "M18 4c6.5 7.5 10 12.5 10 17.5a10 10 0 0 1-20 0C8 16.5 11.5 11.5 18 4z";

/** 一滴水，里面的水位随进度从底涨到满。 */
export function FillingDrop({ level, className }: { level: number; className?: string }) {
	const clip = useId();
	return (
		<svg aria-hidden="true" viewBox="0 0 36 36" className={cn("size-9", className)}>
			<clipPath id={clip}>
				<path d={DROP} />
			</clipPath>
			<path d={DROP} fill="currentColor" opacity="0.3" />
			<g clipPath={`url(#${clip})`}>
				<rect
					width="36"
					height="40"
					fill="currentColor"
					className="transition-transform duration-150 ease-linear motion-reduce:transition-none"
					style={{ transform: `translateY(${33 - 28 * level}px)` }}
				/>
			</g>
		</svg>
	);
}
