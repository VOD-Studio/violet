import { type SpringOptions, springSet, springStop, springTo } from "@shared/lib/spring";
import { dropPath, linkPath } from "@shared/lib/water/water-path";
import type { EmojiPickerItem } from "@violet/ui";
import { cn } from "cn";
import { ChevronDown } from "lucide-react";
import { usePresence } from "motion/react";
import { type Ref, useLayoutEffect, useRef } from "react";

/** 相邻两个表情的圆心最多隔这么远，像素；窄屏按可用宽度收紧。 */
const GAP = 43;
/** 每个表情底下那滴水的半径。 */
const RADIUS = 25;
/** 还没长出来时缩在下方这么远。 */
const SINK = 34;

/** 托盘里的一滴水。 */
interface Droplet {
	element: HTMLElement;
	size: number;
	/** 离起点多远，1 为到位。 */
	spread: number;
	paint: () => void;
}

export interface MessageReactionTrayProps {
	ref: Ref<HTMLDivElement>;
	items: readonly EmojiPickerItem[];
	/** 自己的消息从右往左排。 */
	mine: boolean;
	/** 托盘的左上角；还没量好时为 null，先隐藏。 */
	position: { x: number; y: number } | null;
	onPick: (item: EmojiPickerItem, element: HTMLElement) => void;
	onMore: () => void;
}

/** 常用回应：一串连在一起的水滴，从消息这一头依次冒出来，收起时倒着缩回去。 */
export function MessageReactionTray({
	ref,
	items,
	mine,
	position,
	onPick,
	onMore,
}: MessageReactionTrayProps) {
	const hostRef = useRef<HTMLDivElement>(null);
	const pathRef = useRef<SVGPathElement>(null);
	const drops = useRef<Droplet[]>([]);
	const [present, remove] = usePresence();
	const ready = position !== null;
	const count = items.length + 1;

	// biome-ignore lint/correctness/useExhaustiveDependencies: 个数变了要重新取按钮
	useLayoutEffect(() => {
		const host = hostRef.current;
		if (!host || !ready) return;
		const draw = () => {
			let path = "";
			const spots = drops.current.map(({ element, size, spread }, index) => {
				const home = element.offsetLeft + element.offsetWidth / 2;
				const start = mine ? host.offsetWidth - RADIUS : RADIUS;
				const x = start + (home - start) * (index ? spread : 1);
				const y = RADIUS + (1 - size) * SINK;
				element.style.transform = `translate(${x - home}px, ${y - RADIUS}px) scale(${Math.max(0, size)})`;
				return { x, y, radius: RADIUS * Math.max(0, size) };
			});
			spots.forEach((spot, index) => {
				path += dropPath(spot);
				if (index) path += linkPath(spots[index - 1], spot, 1.3);
			});
			pathRef.current?.setAttribute("d", path);
		};
		drops.current = [...host.querySelectorAll("button")].map((element) => ({
			element,
			size: 0,
			spread: 0,
			paint: draw,
		}));
		draw();
		drops.current.forEach((drop, index) => {
			springTo(drop, "size", 1, { ...GROW, delay: 40 + index * 22 });
			springTo(drop, "spread", 1, { ...SPREAD, delay: 40 + index * 13 });
		});
		return () => {
			for (const drop of drops.current) springStop(drop);
		};
	}, [ready, mine, count]);

	useLayoutEffect(() => {
		if (present) return;
		const list = drops.current;
		if (list.length === 0) {
			remove();
			return;
		}
		list.forEach((drop, index) => {
			const delay = (list.length - 1 - index) * 13;
			springSet(drop, "spread", drop.spread);
			springTo(drop, "spread", 0, { ...FOLD, delay });
			springTo(drop, "size", 0, {
				...SHRINK,
				delay,
				onDone: index === 0 ? remove : undefined,
			});
		});
	}, [present, remove]);

	return (
		<div
			ref={(node) => {
				hostRef.current = node;
				if (typeof ref === "function") ref(node);
				else if (ref) ref.current = node;
			}}
			role="toolbar"
			aria-label="常用回应"
			className={cn("absolute flex h-12.5", mine && "flex-row-reverse")}
			style={{
				left: position?.x ?? 0,
				top: position?.y ?? 0,
				width: `min(${GAP * (count - 1) + RADIUS * 2}px, calc(100% - 1.5rem))`,
				visibility: ready ? undefined : "hidden",
			}}
		>
			<svg
				aria-hidden="true"
				className="pointer-events-none absolute inset-0 size-full overflow-visible text-popover drop-shadow-lg"
			>
				<path ref={pathRef} fill="currentColor" />
			</svg>
			{items.map((item) => (
				<button
					key={item.id}
					type="button"
					aria-label={item.selected ? `${item.name}，已回应` : item.name}
					aria-pressed={Boolean(item.selected)}
					className={cn(BUTTON, "text-2xl [&_img]:size-6.5 [&_img]:object-contain")}
					onClick={(event) => onPick(item, event.currentTarget)}
					tabIndex={-1}
				>
					<span
						aria-hidden="true"
						className={cn(
							"transition-transform group-hover/quick:scale-115 motion-reduce:transition-none",
							item.selected && "drop-shadow-[0_0_5px_var(--lake-deep)]",
						)}
					>
						{item.content}
					</span>
				</button>
			))}
			<button
				type="button"
				aria-label="更多表情"
				className={cn(BUTTON, "text-foreground")}
				onClick={onMore}
				tabIndex={-1}
			>
				<ChevronDown className="size-5.5" />
			</button>
		</div>
	);
}

const BUTTON =
	"group/quick relative grid h-12.5 min-w-0 flex-1 place-items-center rounded-full focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ring";
const GROW: SpringOptions = { stiffness: 420, damping: 21 };
const SPREAD: SpringOptions = { stiffness: 330, damping: 24 };
const SHRINK: SpringOptions = { stiffness: 620, damping: 46 };
const FOLD: SpringOptions = { stiffness: 520, damping: 42 };
