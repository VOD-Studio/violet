import { type SpringOptions, springSet, springStop, springTo } from "@shared/lib/spring";
import { cn } from "cn";
import { type ReactNode, useLayoutEffect, useRef } from "react";

export interface SpringHeightProps {
	children: ReactNode;
	className?: string;
	/** 变高时的弹簧，变矮时用 `shrink`。 */
	grow?: SpringOptions;
	shrink?: SpringOptions;
	/** 挂载时从 0 高度长出来。 */
	fromZero?: boolean;
}

/**
 * 高度跟着内容走的容器：内容换了或多出一行时弹到新高度，不会跳。
 *
 * @remarks 动的是布局高度，只用在行数不多的面板里，不要包住长列表。
 */
export function SpringHeight({
	children,
	className,
	grow = GROW,
	shrink = grow,
	fromZero = false,
}: SpringHeightProps) {
	const boxRef = useRef<HTMLDivElement>(null);
	const innerRef = useRef<HTMLDivElement>(null);
	const springs = useRef({ grow, shrink });
	springs.current = { grow, shrink };

	useLayoutEffect(() => {
		const box = boxRef.current;
		const inner = innerRef.current;
		if (!box || !inner || typeof ResizeObserver === "undefined") return;
		const target = {
			height: fromZero ? 0 : inner.offsetHeight,
			paint() {
				box.style.height = `${Math.max(0, target.height).toFixed(1)}px`;
			},
		};
		let goal = target.height;
		target.paint();
		const follow = () => {
			const next = inner.offsetHeight;
			if (next === goal) return;
			const spring = next > goal ? springs.current.grow : springs.current.shrink;
			goal = next;
			springTo(target, "height", next, spring);
		};
		follow();
		const observer = new ResizeObserver(follow);
		observer.observe(inner);
		return () => {
			observer.disconnect();
			springStop(target);
			springSet(target, "height", goal);
		};
	}, [fromZero]);

	return (
		<div ref={boxRef} className={cn("overflow-clip [overflow-clip-margin:4px]", className)}>
			<div ref={innerRef}>{children}</div>
		</div>
	);
}

const GROW: SpringOptions = { stiffness: 420, damping: 34 };
