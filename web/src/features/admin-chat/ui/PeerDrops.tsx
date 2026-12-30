import { dropPath, linkPath } from "@features/chat/ui/lake/bubble-path";
import { cn } from "cn";

export type PeerLink = "joined" | "plain" | "blocked";

/** 两滴水的距离：连着是加密互通，隔一道缝是没有加密，离得远是屏蔽了。 */
const GAP = { joined: 0, plain: 14, blocked: 24 };
const OURS = { x: 18, y: 22, radius: 15 };

/** 用两滴水画出和一个站点连得怎么样，文字说明由旁边给。 */
export function PeerDrops({ link, className }: { link: PeerLink; className?: string }) {
	const theirs = { ...OURS, x: 50 + GAP[link] };
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 108 44"
			className={cn("h-11 w-27 shrink-0", className)}
			fill={link === "blocked" ? "var(--lake-soft-strong)" : "var(--lake-deep)"}
		>
			<path d={dropPath(OURS) + (link === "joined" ? linkPath(OURS, theirs, 2.2) : "")} />
			<path
				d={dropPath(theirs)}
				fill={link === "blocked" ? undefined : "var(--lake-mine-to)"}
			/>
			{link === "plain" && (
				<path
					d={[36, 41, 46].map((x) => dropPath({ x, y: 22, radius: 1.8 })).join("")}
					fill="var(--lake-coral)"
				/>
			)}
		</svg>
	);
}
