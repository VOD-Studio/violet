import {
	type ComponentProps,
	createContext,
	type PointerEvent,
	type ReactNode,
	type Ref,
	useCallback,
	useContext,
	useImperativeHandle,
	useLayoutEffect,
	useRef,
	useSyncExternalStore,
} from "react";
import { cn } from "./lib/utils.ts";

const watch = (query: string) => (changed: () => void) => {
	const media = matchMedia(query);
	media.addEventListener("change", changed);
	return () => media.removeEventListener("change", changed);
};
const QUERIES = { lg: "(min-width: 64rem)", xl: "(min-width: 80rem)" };
const WATCHES = { lg: watch(QUERIES.lg), xl: watch(QUERIES.xl) };
/** 屏幕是否够宽。默认的 lg 能并排放下列表和详情 */
export const useWide = (at: keyof typeof QUERIES = "lg") =>
	useSyncExternalStore(WATCHES[at], () => matchMedia(QUERIES[at]).matches);

/** 滚动停下之后，滑块过多久开始淡出，由 style.css 里的过渡再延迟 */
const SETTLE = 150;

/**
 * 竖向滚动的一块，滑块盖在内容上，不占位置。还能继续滚的一边会淡出。
 *
 * 高度由外层布局或 className 决定，className 作用于外框，inner 作用于内容。其余属性落在内容上。
 */
export function Scroll({
	className,
	inner,
	viewport,
	onScroll,
	children,
	tabIndex,
	...rest
}: Omit<ComponentProps<"div">, "onScroll" | "ref"> & {
	inner?: string;
	viewport?: Ref<HTMLDivElement>;
	onScroll?: (viewport: HTMLDivElement) => void;
}) {
	const frame = useRef<HTMLDivElement>(null);
	const view = useRef<HTMLDivElement>(null);
	const content = useRef<HTMLDivElement>(null);
	const stop = useRef(0);
	// 可以聚焦时名称和角色要在同一个元素上
	const focusable = tabIndex !== undefined;
	const drag = useRef<{ from: number; scroll: number; ratio: number } | null>(null);
	useImperativeHandle(viewport, () => view.current as HTMLDivElement, []);
	// 直接改样式，滚动时不重新渲染内容
	const measure = useCallback(() => {
		const el = view.current;
		if (!el || !frame.current) return;
		const range = getComputedStyle(el).overflowY === "visible" ? 0 : el.scrollHeight - el.clientHeight;
		const { style, dataset } = frame.current;
		dataset.over = String(range > 1);
		dataset.above = String(range > 1 && el.scrollTop > 1);
		dataset.below = String(range - el.scrollTop > 1);
		style.setProperty("--ratio", String(el.clientHeight / Math.max(1, el.scrollHeight)));
		style.setProperty("--progress", String(range > 1 ? Math.min(1, Math.max(0, el.scrollTop / range)) : 0));
	}, []);
	useLayoutEffect(() => {
		measure();
		const observer = new ResizeObserver(measure);
		if (view.current) observer.observe(view.current);
		if (content.current) observer.observe(content.current);
		return () => {
			observer.disconnect();
			clearTimeout(stop.current);
		};
	}, [measure]);
	const start = (e: PointerEvent<HTMLElement>) => {
		const el = view.current;
		const track = e.currentTarget.parentElement;
		if (e.button !== 0 || !el || !track) return;
		// 拖动时不选中文字，焦点也不变
		e.preventDefault();
		const room = track.clientHeight - e.currentTarget.offsetHeight;
		drag.current = { from: e.clientY, scroll: el.scrollTop, ratio: room > 0 ? (el.scrollHeight - el.clientHeight) / room : 0 };
		e.currentTarget.setPointerCapture(e.pointerId);
	};
	return (
		<div ref={frame} className={cn("scroll relative flex min-h-0 min-w-0 flex-col", className)}>
			<div
				{...(focusable && { ...rest, tabIndex })}
				ref={view}
				className="scroll-view min-h-0 grow overflow-x-hidden overflow-y-auto"
				onScroll={(e) => {
					if (e.target !== e.currentTarget) return;
					measure();
					onScroll?.(e.currentTarget);
					const { dataset } = frame.current as HTMLDivElement;
					dataset.moving = "true";
					clearTimeout(stop.current);
					stop.current = window.setTimeout(() => delete dataset.moving, SETTLE);
				}}
			>
				<div {...(!focusable && rest)} ref={content} className={inner}>
					{children}
				</div>
			</div>
			<div aria-hidden="true" className="scroll-track">
				<span
					onPointerDown={start}
					onPointerMove={({ clientY }) => {
						if (drag.current && view.current)
							view.current.scrollTop = drag.current.scroll + (clientY - drag.current.from) * drag.current.ratio;
					}}
					onLostPointerCapture={() => {
						drag.current = null;
					}}
				/>
			</div>
		</div>
	);
}

const Apart = createContext(false);

/** 并排的几栏。屏幕够宽时占满页面剩下的高度，每一栏各滚各的；放不下时排成一列，跟着页面滚动 */
export function Columns({ at = "lg", className, children }: { at?: "lg" | "xl"; className?: string; children: ReactNode }) {
	const apart = useWide(at);
	return (
		<Apart value={apart}>
			<div
				className={cn(
					"grid grid-cols-1 gap-x-8",
					// 抵消 Page 的内边距，每一栏的滚动区到面板边缘为止
					apart ? "-mt-5 -mb-8 min-h-0 grow basis-0 grid-rows-[minmax(0,1fr)]" : "items-start gap-y-8",
					className,
				)}
			>
				{children}
			</div>
		</Apart>
	);
}

/** Columns 里的一栏 */
export function Column({ label, className, children }: { label?: string; className?: string; children: ReactNode }) {
	const apart = useContext(Apart);
	return apart ? (
		<Scroll
			role={label ? "region" : undefined}
			aria-label={label}
			className="-mx-4 last:-mr-8 last:[&>.scroll-view>*]:pr-8"
			inner={cn("flex min-h-full flex-col px-4 pt-5 pb-8", className)}
		>
			{children}
		</Scroll>
	) : (
		// biome-ignore lint/a11y/useAriaPropsSupportedByRole: 有名称时角色是 region
		<div role={label ? "region" : undefined} aria-label={label} className={cn("flex min-w-0 flex-col", className)}>
			{children}
		</div>
	);
}
