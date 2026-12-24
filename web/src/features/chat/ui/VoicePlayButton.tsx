import { cn } from "cn";
import type { ComponentProps } from "react";

const DISC = "M18 0a18 18 0 1 0 0 36a18 18 0 1 0 0-36Z";
// 图形从圆里挖空，露出气泡自己的底色，任何气泡主题下都清楚
const SHAPES = {
	play: "M14.2 11.3c0-1.2 1.3-1.9 2.3-1.3l9.6 6.5c.9.6.9 1.9 0 2.5l-9.6 6.5c-1 .7-2.3 0-2.3-1.2Z",
	pause: "M13.5 11h1.5a1.5 1.5 0 0 1 1.5 1.5v11a1.5 1.5 0 0 1-1.5 1.5h-1.5a1.5 1.5 0 0 1-1.5-1.5v-11a1.5 1.5 0 0 1 1.5-1.5ZM21 11h1.5a1.5 1.5 0 0 1 1.5 1.5v11a1.5 1.5 0 0 1-1.5 1.5H21a1.5 1.5 0 0 1-1.5-1.5v-11A1.5 1.5 0 0 1 21 11Z",
	retry: "M18 9.5a8.5 8.5 0 1 0 8.5 8.5h-2.4A6.1 6.1 0 1 1 18 11.9c1.5 0 2.9.55 4 1.5l-2.6 2.6h7V9l-2.7 2.7A8.5 8.5 0 0 0 18 9.5Z",
};

export interface VoicePlayButtonProps extends Omit<ComponentProps<"button">, "children"> {
	shape: keyof typeof SHAPES;
	"aria-label": string;
	/** 声音还没到时外圈转动。 */
	loading?: boolean;
}

/** 实心圆形播放键，颜色跟随所在位置的文字。 */
export function VoicePlayButton({
	shape,
	loading = false,
	className,
	...props
}: VoicePlayButtonProps) {
	return (
		<button
			type="button"
			{...props}
			aria-busy={loading || undefined}
			title={props["aria-label"]}
			className={cn(
				"size-9 shrink-0 rounded-full transition-opacity hover:opacity-80 active:opacity-65 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current disabled:opacity-40",
				className,
			)}
		>
			<svg aria-hidden="true" viewBox="0 0 36 36" className="size-full">
				<path
					d={`${DISC}${SHAPES[shape]}`}
					fill="currentColor"
					fillRule="evenodd"
					className={cn(
						"origin-center transition-transform duration-200 motion-reduce:transition-none",
						loading && "scale-82",
					)}
				/>
				{loading && (
					<circle
						cx={18}
						cy={18}
						r={17}
						fill="none"
						stroke="currentColor"
						strokeWidth={1.6}
						strokeLinecap="round"
						strokeDasharray="70 107"
						className="origin-center animate-spin"
					/>
				)}
			</svg>
		</button>
	);
}
