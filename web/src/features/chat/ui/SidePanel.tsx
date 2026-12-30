import { type SpringOptions, springStop, springTo } from "@shared/lib/spring";
import { WaterButton } from "@violet/ui";
import { cn } from "cn";
import { X } from "lucide-react";
import { usePresence } from "motion/react";
import { type ReactNode, useLayoutEffect, useRef } from "react";

export interface SidePanelProps {
	title: string;
	/** 手机上只占下面一截，上面留着看效果；不给时占满整屏。 */
	half?: boolean;
	className?: string;
	children: ReactNode;
	onClose: () => void;
}

const SLIDE: SpringOptions = { stiffness: 260, damping: 31 };

/**
 * 从右边滑进来的一栏，不挡住左边的对话。放进 `AnimatePresence` 才有收起的动作。
 *
 * @remarks 对话要不要让出宽度由 `useSideRoom` 管。
 */
export function SidePanel({ title, half = false, className, children, onClose }: SidePanelProps) {
	const ref = useRef<HTMLElement>(null);
	const headingRef = useRef<HTMLHeadingElement>(null);
	const slide = useRef<{ x: number; paint: () => void } | null>(null);
	const opener = useRef<Element | null>(null);
	const [present, remove] = usePresence();

	useLayoutEffect(() => {
		const panel = ref.current;
		if (!panel) return;
		const upward = half && window.matchMedia?.("(max-width: 767px)").matches;
		const target = {
			x: 0,
			paint() {
				const hidden = (1 - target.x) * 104;
				panel.style.transform =
					Math.abs(hidden) < 0.02
						? ""
						: `translate${upward ? "Y" : "X"}(${hidden.toFixed(2)}%)`;
			},
		};
		slide.current = target;
		target.paint();
		springTo(target, "x", 1, SLIDE);
		opener.current = document.activeElement;
		headingRef.current?.focus({ preventScroll: true });
		return () => springStop(target);
	}, [half]);

	useLayoutEffect(() => {
		if (present) return;
		const focused = document.activeElement;
		const left = !focused || focused === document.body || ref.current?.contains(focused);
		if (left && opener.current instanceof HTMLElement && opener.current.isConnected) {
			opener.current.focus({ preventScroll: true });
		}
		if (slide.current) springTo(slide.current, "x", 0, { ...SLIDE, onDone: remove });
		else remove();
	}, [present, remove]);

	return (
		<aside
			ref={ref}
			aria-label={title}
			inert={!present}
			onKeyDown={(event) => {
				if (event.key !== "Escape" || event.defaultPrevented) return;
				if (event.nativeEvent.isComposing) return;
				event.stopPropagation();
				onClose();
			}}
			className={cn(
				"absolute inset-y-0 right-0 z-20 flex w-full flex-col overflow-hidden bg-card pt-4.5 text-card-foreground shadow-[0_0_30px_var(--lake-shade)] will-change-transform contain-strict md:w-84 md:rounded-l-[30px]",
				half && "max-md:top-auto max-md:h-[58%] max-md:rounded-t-[30px]",
				className,
			)}
		>
			<div className="mb-2 flex h-10.5 shrink-0 items-center pr-3.5 pl-5">
				<h2
					ref={headingRef}
					tabIndex={-1}
					className="min-w-0 flex-1 truncate text-lg font-bold outline-none"
				>
					{title}
				</h2>
				<WaterButton iconOnly variant="ghost" aria-label="关闭" onClick={onClose}>
					<X className="size-5.5" />
				</WaterButton>
			</div>
			{children}
		</aside>
	);
}
