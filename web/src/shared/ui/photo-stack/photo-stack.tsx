/**
 * PhotoStack - 照片堆叠。
 *
 * 顶图按原始顺序翻页，不循环；展开时每张照片从堆叠飞到网格里自己的格子，收起时原路飞回，
 * 图片节点始终是同一份。传入 renderExpanded 的展开态内容不同，改用散开与归位的队形过渡。
 * 收拢期间视口跟随舞台平滑回滚。
 */
import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { Layers, LayoutGrid } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
	type PhotoStackFormation,
	PhotoStackStage,
	type PhotoStackStageHandle,
} from "./photo-stack-stage";

export interface PhotoStackImage {
	src: string;
	alt?: string;
}

export interface PhotoStackProps {
	/** 图片列表，按展示顺序排列。 */
	images: PhotoStackImage[];
	/** 卡片下方元信息区。 */
	footer?: React.ReactNode;
	/** 栈面比例，默认竖向 3:4。 */
	aspectClass?: string;
	/**
	 * 堆叠停靠的位置，默认 center，后卡向两侧露边。
	 * start 与 end 让顶图紧贴对应一侧，后卡只歪出四角，用于需要和气泡、正文边缘对齐的场景。
	 */
	align?: "start" | "center" | "end";
	/** 舞台宽度等附加类名，默认 `w-[72%]`。 */
	stageClassName?: string;
	/** 折叠态顶图的原生加载策略，默认 eager。 */
	loading?: "eager" | "lazy";
	className?: string;
	/** 是否渲染舞台浮动覆盖层（页码胶囊与翻页钮），默认 true。 */
	overlay?: boolean;
	/** 是否显示底部「展开全部」控制，默认 true。 */
	expandable?: boolean;
	/** 收起后是否把视口带回舞台中心，默认 true；聊天等由外层管理滚动位置的场景应关闭。 */
	followOnCollapse?: boolean;
	/** 自定义展开态渲染。未提供时照片原地铺成网格。 */
	renderExpanded?: (props: {
		images: PhotoStackImage[];
		currentIndex: number;
		collapse: () => void;
	}) => React.ReactNode;
	/** 点击顶图或网格中的图片时返回原始下标，并附带触发元素供灯箱定位。 */
	onImageOpen?: (index: number, triggerElement?: HTMLElement | null) => void;
}
/** 收拢期间持续跟随的时长，需覆盖展板退场、容器收拢与卡片归位。 */
const SCROLL_FOLLOW_MS = 750;

/** 找到承载舞台的最近滚动容器，默认回退 window。 */
function scrollAncestorOf(node: Element): Element | null {
	let current = node.parentElement;
	while (current) {
		const { overflowY } = window.getComputedStyle(current);
		if (overflowY === "auto" || overflowY === "scroll") return current;
		current = current.parentElement;
	}
	return null;
}

/**
 * 照片堆叠：拖拽越过阈值后将当前卡插入后槽，并让下一卡切到顶层。
 */
export function PhotoStack({
	images,
	footer,
	aspectClass = "aspect-3/4",
	align = "center",
	stageClassName,
	loading,
	className,
	overlay = true,
	expandable = true,
	followOnCollapse = true,
	renderExpanded,
	onImageOpen,
}: PhotoStackProps) {
	const [currentIndex, setCurrentIndex] = useState(0);
	const [expanded, setExpanded] = useState(false);
	const [formation, setFormation] = useState<PhotoStackFormation>("idle");
	const layoutPrefix = useId();
	const reduceMotion = useReducedMotion();
	const frameRef = useRef<HTMLDivElement>(null);
	const stageRef = useRef<PhotoStackStageHandle>(null);
	const followHandle = useRef(0);

	useEffect(() => {
		setCurrentIndex((index) => Math.min(index, Math.max(images.length - 1, 0)));
	}, [images.length]);

	useEffect(() => () => window.cancelAnimationFrame(followHandle.current), []);

	const stopScrollFollow = useCallback(() => {
		window.cancelAnimationFrame(followHandle.current);
	}, []);

	// 把舞台视觉中心逐帧锚回滚动视口中心：高度收缩时视口被平滑带回，而非跳变。
	const startScrollFollow = useCallback(() => {
		window.cancelAnimationFrame(followHandle.current);
		const startedAt = performance.now();
		const tick = () => {
			const node = frameRef.current;
			if (node) {
				const rect = node.getBoundingClientRect();
				const scroller = scrollAncestorOf(node);
				if (scroller) {
					const bounds = scroller.getBoundingClientRect();
					scroller.scrollTop +=
						rect.top + rect.height / 2 - (bounds.top + bounds.height / 2);
				} else {
					window.scrollTo(
						0,
						window.scrollY + rect.top + rect.height / 2 - window.innerHeight / 2,
					);
				}
			}
			if (performance.now() - startedAt < SCROLL_FOLLOW_MS) {
				followHandle.current = window.requestAnimationFrame(tick);
			}
		};
		followHandle.current = window.requestAnimationFrame(tick);
	}, []);

	if (images.length === 0) return null;

	const swap = reduceMotion ? { duration: 0 } : { duration: 0.18 };

	const toggleExpanded = () => {
		if (!renderExpanded) {
			if (!reduceMotion) stageRef.current?.capture();
			setExpanded(!expanded);
			if (!expanded) stopScrollFollow();
			else if (followOnCollapse && !reduceMotion) startScrollFollow();
			return;
		}
		if (formation !== "idle") return;
		if (expanded) {
			setExpanded(false);
			if (reduceMotion) {
				if (followOnCollapse) frameRef.current?.scrollIntoView({ block: "center" });
				return;
			}
			setFormation("assemble");
			if (followOnCollapse) startScrollFollow();
			return;
		}
		if (reduceMotion) {
			setExpanded(true);
			return;
		}
		stopScrollFollow();
		setFormation("scatter");
	};

	const handleFormationSettled = () => {
		if (formation === "scatter") setExpanded(true);
		setFormation("idle");
	};

	const stage = (
		<PhotoStackStage
			ref={stageRef}
			frameRef={frameRef}
			images={images}
			currentIndex={currentIndex}
			aspectClass={aspectClass}
			stageClassName={cn(
				align === "start" && "ml-0 mr-auto",
				align === "end" && "ml-auto mr-0",
				stageClassName,
			)}
			arrangement={align === "center" ? "fan" : "heap"}
			loading={loading}
			overlay={overlay}
			expanded={expanded && !renderExpanded}
			formation={formation}
			onFormationSettled={handleFormationSettled}
			onIndexChange={setCurrentIndex}
			onImageOpen={onImageOpen}
		/>
	);

	return (
		<article className={cn("group", className)} data-photo-stack={layoutPrefix}>
			{renderExpanded ? (
				// 容器 layout：展开/收起时高度平滑生长或收拢，popLayout 交叉避免空窗
				<motion.div
					ref={frameRef}
					layout
					transition={
						reduceMotion
							? { duration: 0 }
							: { duration: 0.35, ease: [0.22, 1, 0.36, 1] }
					}
				>
					<AnimatePresence initial={false} mode="popLayout">
						<motion.div
							key={expanded ? "expanded" : "stage"}
							initial={{ opacity: 0 }}
							animate={{ opacity: 1 }}
							exit={{ opacity: 0 }}
							transition={swap}
						>
							{expanded
								? renderExpanded({
										images,
										currentIndex,
										collapse: () => {
											if (formation === "idle") toggleExpanded();
										},
									})
								: stage}
						</motion.div>
					</AnimatePresence>
				</motion.div>
			) : (
				<div ref={frameRef} className="relative">
					{stage}
				</div>
			)}
			{(footer || expandable) && (
				<div
					className={cn(
						"mt-3 flex items-start gap-3",
						footer || align === "center"
							? "justify-between"
							: align === "end"
								? "justify-end"
								: "justify-start",
					)}
				>
					{(footer || align === "center") && (
						<div className="min-w-0 flex-1">{footer}</div>
					)}
					{expandable && (
						<button
							type="button"
							onClick={toggleExpanded}
							disabled={formation !== "idle"}
							aria-expanded={expanded}
							aria-label={
								expanded ? "收起为堆叠" : `展开全部照片，共 ${images.length} 张`
							}
							className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-card/80 px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors duration-200 hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
						>
							{expanded ? (
								<Layers {...iconProps(14)} />
							) : (
								<LayoutGrid {...iconProps(14)} />
							)}
							<span>{expanded ? "收起" : `展开 ${images.length} 张`}</span>
						</button>
					)}
				</div>
			)}
		</article>
	);
}
