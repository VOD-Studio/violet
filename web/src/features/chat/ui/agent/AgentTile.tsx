import { cn } from "cn";
import type { CSSProperties } from "react";
import { AgentIcon } from "./AgentIcon";

/** 名字也用这四种颜色，按做的是哪一类事分配；没列出的用第一种。 */
const TONES: Record<string, number> = {
	read: 1,
	file: 1,
	chat: 1,
	usage: 1,
	memory: 2,
	agent: 2,
	image: 3,
	music: 3,
	voice: 3,
	write: 3,
};
/** 进行中图标的动法：想的时候一胀一缩，写和画左右动，其余的四处看。 */
const MOVES: Record<string, string> = {
	think: "ag-think",
	write: "ag-write",
	image: "ag-write",
	music: "ag-bob",
	voice: "ag-bob",
	agent: "ag-bob",
};
const SIZES = {
	sm: "size-6.5 rounded-[9px]",
	md: "size-7.5 rounded-[11px]",
	lg: "size-8.5 rounded-xl",
};

/** 四种分类色里的一种，放进 `--tone`。 */
export function agentTone(index: number): CSSProperties {
	return { "--tone": `var(--lake-name-${index % 4})` } as CSSProperties;
}

export interface AgentTileProps {
	/** 步骤的图标名，或 `think`、`failed`。 */
	name?: string;
	size?: keyof typeof SIZES;
	/** 正在做，图标会动。 */
	running?: boolean;
	className?: string;
}

/** 一件事的图标，衬着同色的浅底方块。 */
export function AgentTile({ name = "", size = "md", running, className }: AgentTileProps) {
	const failed = name === "failed";
	const tone = Object.hasOwn(TONES, name) ? TONES[name] : 0;
	return (
		<span
			aria-hidden="true"
			data-running={running || undefined}
			style={failed ? ({ "--tone": "var(--destructive)" } as CSSProperties) : agentTone(tone)}
			className={cn(
				"grid shrink-0 place-items-center bg-[color-mix(in_oklab,var(--tone)_14%,transparent)] text-(--tone)",
				SIZES[size],
				className,
			)}
		>
			<AgentIcon
				name={name}
				size={size === "lg" ? 20 : size === "md" ? 16 : 14}
				className={cn(running && (Object.hasOwn(MOVES, name) ? MOVES[name] : "ag-look"))}
			/>
		</span>
	);
}
