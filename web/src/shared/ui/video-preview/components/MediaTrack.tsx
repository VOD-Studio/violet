import { cn } from "cn";
import {
	type KeyboardEvent,
	type PointerEvent,
	type RefObject,
	useEffect,
	useRef,
	useState,
} from "react";

export interface MediaTrackProps {
	label: string;
	value: number;
	max: number;
	/** 方向键每次移动多少。 */
	step: number;
	/** 已缓冲到的位置。 */
	buffered?: number;
	/** 竖着放，向上变大。 */
	vertical?: boolean;
	/** 读屏与悬停提示的文字。 */
	formatValue: (value: number) => string;
	/** 悬停和拖动时在上方显示数值。 */
	tip?: boolean;
	/** 正在播放的视频，给出时进度逐帧前进，不按上报间隔跳动。 */
	live?: RefObject<HTMLVideoElement | null>;
	onChange: (value: number) => void;
	/** 按住开始拖动与松开。 */
	onDragging?: (dragging: boolean) => void;
	className?: string;
}

/** 播放器里的进度条与音量条，按住任意位置即可拖动。 */
export function MediaTrack({
	label,
	value,
	max,
	step,
	buffered,
	vertical = false,
	formatValue,
	tip = false,
	live,
	onChange,
	onDragging,
	className,
}: MediaTrackProps) {
	const rootRef = useRef<HTMLDivElement>(null);
	const [dragging, setDragging] = useState(false);
	const [hover, setHover] = useState<number | null>(null);
	const ratio = max > 0 ? Math.max(0, Math.min(value / max, 1)) : 0;

	useEffect(() => {
		const root = rootRef.current;
		if (!live || !root || dragging || max <= 0) return;
		let frame = 0;
		const tick = () => {
			const video = live.current;
			if (video) root.style.setProperty("--at", String(Math.min(video.currentTime / max, 1)));
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	}, [live, dragging, max]);

	const at = (event: PointerEvent) => {
		const rect = rootRef.current?.getBoundingClientRect();
		if (!rect) return 0;
		const part = vertical
			? (rect.bottom - event.clientY) / rect.height
			: (event.clientX - rect.left) / rect.width;
		return Math.max(0, Math.min(part, 1)) * max;
	};
	const stop = () => {
		if (!dragging) return;
		setDragging(false);
		onDragging?.(false);
	};
	const onKeyDown = (event: KeyboardEvent) => {
		const next = {
			ArrowRight: value + step,
			ArrowUp: value + step,
			ArrowLeft: value - step,
			ArrowDown: value - step,
			PageUp: value + max / 10,
			PageDown: value - max / 10,
			Home: 0,
			End: max,
		}[event.key];
		if (next === undefined) return;
		event.preventDefault();
		event.stopPropagation();
		onChange(Math.max(0, Math.min(next, max)));
	};
	const pointed = dragging ? value : hover;

	return (
		<div
			ref={rootRef}
			role="slider"
			tabIndex={0}
			aria-label={label}
			aria-orientation={vertical ? "vertical" : "horizontal"}
			aria-valuemin={0}
			aria-valuemax={max}
			aria-valuenow={Math.min(value, max)}
			aria-valuetext={formatValue(value)}
			data-dragging={dragging || undefined}
			onKeyDown={onKeyDown}
			onPointerDown={(event) => {
				if (event.button !== 0 || max <= 0) return;
				event.stopPropagation();
				event.currentTarget.setPointerCapture?.(event.pointerId);
				setDragging(true);
				onDragging?.(true);
				onChange(at(event));
			}}
			onPointerMove={(event) => {
				if (dragging) onChange(at(event));
				else if (event.pointerType === "mouse") setHover(at(event));
			}}
			onPointerUp={stop}
			onPointerCancel={stop}
			onPointerLeave={() => setHover(null)}
			className={cn(
				"group/track relative flex cursor-pointer touch-none items-center justify-center rounded-full outline-none select-none",
				vertical ? "h-20 w-8" : "h-8 w-full",
				className,
			)}
			style={{ "--at": ratio } as React.CSSProperties}
		>
			<span
				className={cn(
					"relative block overflow-hidden rounded-full bg-current/25 transition-[width,height] duration-150",
					vertical
						? "h-full w-1 group-focus-visible/track:w-1.5 group-hover/track:w-1.5 group-data-dragging/track:w-1.5"
						: "h-1 w-full group-focus-visible/track:h-1.5 group-hover/track:h-1.5 group-data-dragging/track:h-1.5",
				)}
			>
				{buffered !== undefined && max > 0 && (
					<span
						className="absolute inset-0 origin-left bg-current/30 transition-transform duration-300"
						style={{ transform: `scaleX(${Math.min(buffered / max, 1)})` }}
					/>
				)}
				<span
					className={cn(
						"absolute inset-0 bg-current",
						vertical ? "origin-bottom scale-y-(--at)" : "origin-left scale-x-(--at)",
					)}
				/>
			</span>
			<span
				className={cn(
					"pointer-events-none absolute size-3.5 rounded-full bg-current opacity-0 shadow-sm transition-[opacity,scale] duration-150 group-hover/track:opacity-100 group-focus-visible/track:opacity-100 group-focus-visible/track:outline-2 group-focus-visible/track:outline-offset-2 group-focus-visible/track:outline-current group-data-dragging/track:scale-120 group-data-dragging/track:opacity-100 pointer-coarse:opacity-100",
					vertical
						? "bottom-[calc(var(--at)*100%)] translate-y-1/2"
						: "left-[calc(var(--at)*100%)] -translate-x-1/2",
				)}
			/>
			{tip && pointed !== null && max > 0 && (
				<span
					aria-hidden="true"
					className="pointer-events-none absolute bottom-full mb-1 -translate-x-1/2 rounded-full bg-(--image-overlay-strong) px-2 py-0.5 text-xs text-(--image-overlay-foreground) tabular-nums"
					style={{
						left: `clamp(1.25rem, ${(pointed / max) * 100}%, calc(100% - 1.25rem))`,
					}}
				>
					{formatValue(pointed)}
				</span>
			)}
		</div>
	);
}
