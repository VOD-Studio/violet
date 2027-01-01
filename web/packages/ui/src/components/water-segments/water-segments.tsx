import { cn } from "cn";
import { animate, motion, useMotionTemplate, useMotionValue, useReducedMotion } from "motion/react";
import { type ReactNode, useId, useLayoutEffect, useRef } from "react";

const LEAD = { type: "spring", stiffness: 520, damping: 38 } as const;
const TRAIL = { type: "spring", stiffness: 230, damping: 26 } as const;

/** 选中的底：先到的一头快，后面的一头慢慢跟上。`index` 为 -1 时不画。 */
function Drop({ index, count }: { index: number; count: number }) {
	const placed = useRef(false);
	const left = useMotionValue((index / count) * 100);
	const right = useMotionValue(((count - 1 - index) / count) * 100);
	const clip = useMotionTemplate`inset(0 ${right}% 0 ${left}% round 999px)`;
	const still = useReducedMotion();

	useLayoutEffect(() => {
		if (index < 0) return;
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

	return index < 0 ? null : (
		<motion.span
			aria-hidden="true"
			style={{ clipPath: clip }}
			className="v-water-segments__drop"
		/>
	);
}

interface SharedProps<T extends string> {
	/** 整组的名称。 */
	label: string;
	value: T;
	segments: readonly { value: T; label: string }[];
	/** 带一层半透明的底，高 50，直接放在湖面上时用。 */
	track?: boolean;
	className?: string;
}

const rootClass = (track: boolean, className?: string) =>
	cn("v-water-segments", track && "v-water-segments--track", className);

export interface WaterSegmentsProps<T extends string> extends SharedProps<T> {
	onValueChange: (value: T) => void;
}

/** 单选的一排页签，选中的底像一滴水滑过去。 */
export function WaterSegments<T extends string>({
	label,
	value,
	onValueChange,
	segments,
	track = false,
	className,
}: WaterSegmentsProps<T>) {
	const name = useId();
	return (
		<div
			role="radiogroup"
			aria-label={label}
			data-slot="water-segments"
			className={rootClass(track, className)}
		>
			<Drop
				index={segments.findIndex((segment) => segment.value === value)}
				count={segments.length}
			/>
			{segments.map((segment) => (
				<label key={segment.value} className="v-water-segments__item">
					<input
						type="radio"
						name={name}
						value={segment.value}
						checked={segment.value === value}
						onChange={() => onValueChange(segment.value)}
						className="v-water-segments__input"
					/>
					{segment.label}
				</label>
			))}
		</div>
	);
}

/** 展开到链接元素上的属性。 */
export interface WaterSegmentLinkProps {
	className: string;
	"aria-current": "page" | undefined;
	children: ReactNode;
}

export interface WaterSegmentLinksProps<T extends string> extends SharedProps<T> {
	/** 画出某一段的链接，属性要原样展开上去；调用方决定用哪种路由。 */
	renderLink: (value: T, props: WaterSegmentLinkProps) => ReactNode;
}

/** 外观与 `WaterSegments` 一样，每一段是一个链接，当前项带 `aria-current="page"`。 */
export function WaterSegmentLinks<T extends string>({
	label,
	value,
	segments,
	renderLink,
	track = false,
	className,
}: WaterSegmentLinksProps<T>) {
	return (
		<div
			role="group"
			aria-label={label}
			data-slot="water-segments"
			className={rootClass(track, className)}
		>
			<Drop
				index={segments.findIndex((segment) => segment.value === value)}
				count={segments.length}
			/>
			{segments.map((segment) =>
				renderLink(segment.value, {
					className: "v-water-segments__item",
					"aria-current": segment.value === value ? "page" : undefined,
					children: segment.label,
				}),
			)}
		</div>
	);
}
