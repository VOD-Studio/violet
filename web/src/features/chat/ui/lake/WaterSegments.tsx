import { cn } from "cn";
import { animate, motion, useMotionTemplate, useMotionValue, useReducedMotion } from "motion/react";
import { useId, useLayoutEffect, useRef } from "react";

const LEAD = { type: "spring", stiffness: 520, damping: 38 } as const;
const TRAIL = { type: "spring", stiffness: 230, damping: 26 } as const;

export interface WaterSegmentsProps<T extends string> {
	label: string;
	value: T;
	onValueChange: (value: T) => void;
	segments: readonly { value: T; label: string }[];
	className?: string;
}

/** 单选的一排页签，选中的底像一滴水滑过去：先到的一头快，后面的一头慢慢跟上。 */
export function WaterSegments<T extends string>({
	label,
	value,
	onValueChange,
	segments,
	className,
}: WaterSegmentsProps<T>) {
	const name = useId();
	const placed = useRef(false);
	const left = useMotionValue(0);
	const right = useMotionValue(0);
	const clip = useMotionTemplate`inset(0 ${right}% 0 ${left}% round 18px)`;
	const still = useReducedMotion();
	const index = segments.findIndex((segment) => segment.value === value);
	const count = segments.length;

	useLayoutEffect(() => {
		// 各段等宽，用百分比就不必随宽度重新量
		const nextLeft = (index / count) * 100;
		const nextRight = ((count - 1 - index) / count) * 100;
		if (!placed.current || still) {
			placed.current = true;
			left.jump(nextLeft);
			right.jump(nextRight);
			return;
		}
		const forward = nextLeft > left.get();
		animate(left, nextLeft, forward ? TRAIL : LEAD);
		animate(right, nextRight, forward ? LEAD : TRAIL);
	}, [index, count, left, right, still]);

	return (
		<div role="radiogroup" aria-label={label} className={cn("relative flex h-9", className)}>
			<motion.span
				aria-hidden="true"
				style={{ clipPath: clip }}
				className="absolute inset-0 bg-selected"
			/>
			{segments.map((segment) => (
				<label
					key={segment.value}
					className="relative flex min-w-0 flex-1 cursor-pointer items-center justify-center rounded-full text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors duration-200 has-checked:font-semibold has-checked:text-foreground has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring"
				>
					<input
						type="radio"
						name={name}
						value={segment.value}
						checked={segment.value === value}
						onChange={() => onValueChange(segment.value)}
						className="sr-only"
					/>
					{segment.label}
				</label>
			))}
		</div>
	);
}
