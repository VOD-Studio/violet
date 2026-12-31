import { dropPath, linkPath } from "@shared/lib/water/water-path";
import { cn } from "cn";

const LEFT = { x: 34, y: 40, radius: 22 };
const RIGHT = { x: 78, y: 34, radius: 26 };
const PATH = dropPath(LEFT) + linkPath(LEFT, RIGHT, 1.8) + dropPath(RIGHT);

/** 两滴连在一起的水，放在空列表的那句话上面。 */
export function DropPair({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 120 70"
			className={cn("block h-17.5 w-30 text-selected", className)}
		>
			<path d={PATH} fill="currentColor" />
		</svg>
	);
}
