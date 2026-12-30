import { type SpringOptions, springStop, springTo } from "@shared/lib/spring";
import { cn } from "cn";
import { usePresence } from "motion/react";
import { type ReactNode, useLayoutEffect, useRef } from "react";

export interface SpillPanelProps {
	label: string;
	/** 从哪里漫开，取面板左上角为原点的坐标；收起时缩回同一处。 */
	origin: (panel: HTMLElement) => { x: number; y: number };
	className?: string;
	children: ReactNode;
	onClose: () => void;
}

/** 盖住下面列表的一层，像水一样从按钮处漫开。放进 `AnimatePresence` 才有收起的动作。 */
export function SpillPanel({ label, origin, className, children, onClose }: SpillPanelProps) {
	const ref = useRef<HTMLElement>(null);
	const circle = useRef<{ size: number; paint: () => void } | null>(null);
	const [present, remove] = usePresence();

	// biome-ignore lint/correctness/useExhaustiveDependencies: 起点只在漫开时取一次
	useLayoutEffect(() => {
		const panel = ref.current;
		if (!panel) return;
		const { x, y } = origin(panel);
		const reach = Math.hypot(panel.offsetWidth, panel.offsetHeight) + 20;
		const target = {
			size: 0,
			paint() {
				panel.style.clipPath =
					target.size > 0.995
						? ""
						: `circle(${(Math.max(0, target.size) * reach).toFixed(1)}px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`;
			},
		};
		circle.current = target;
		target.paint();
		springTo(target, "size", 1, OPEN);
		return () => springStop(target);
	}, []);

	useLayoutEffect(() => {
		if (present) return;
		if (circle.current) springTo(circle.current, "size", 0, { ...CLOSE, onDone: remove });
		else remove();
	}, [present, remove]);

	return (
		<section
			ref={ref}
			role="dialog"
			aria-label={label}
			inert={!present}
			className={cn(
				"absolute inset-0 z-10 flex flex-col bg-card pt-4.5 will-change-[clip-path]",
				className,
			)}
			onKeyDown={(event) => {
				if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
				event.stopPropagation();
				onClose();
			}}
		>
			{children}
		</section>
	);
}

const OPEN: SpringOptions = { stiffness: 120, damping: 22 };
const CLOSE: SpringOptions = { stiffness: 190, damping: 28 };
