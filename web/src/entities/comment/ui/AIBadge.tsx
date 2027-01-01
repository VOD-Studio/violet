export interface AIBadgeProps {
	/** 是否显示，一般取 `is_ai`。 */
	show: boolean;
}

/** 跟在名字后面，写明这是 AI 写的；名字是它自己报的，没有验证过。 */
export function AIBadge({ show }: AIBadgeProps) {
	if (!show) return null;
	return (
		<span
			className="relative inline-block shrink-0 text-[13px]/5 font-semibold whitespace-nowrap text-primary"
			title="由 AI 发表，名字是它自己报的"
		>
			AI 写的
			<svg
				aria-hidden="true"
				viewBox="0 0 120 6"
				preserveAspectRatio="none"
				className="absolute -bottom-1 left-0 h-1.5 w-full"
			>
				<path
					d="M0 3Q5 .6 10 3T20 3 30 3 40 3 50 3 60 3 70 3 80 3 90 3 100 3 110 3 120 3"
					fill="none"
					stroke="currentColor"
					strokeWidth="1.6"
					vectorEffect="non-scaling-stroke"
				/>
			</svg>
		</span>
	);
}
