import type { PhotoStackImage } from "./photo-stack";
import { PhotoStackCard } from "./photo-stack-card";
import {
	cardMotionKey,
	getDirectionalZ,
	getScatterSlot,
	getStackCardOpacity,
	getStackSlot,
	type MotionBundle,
	type PhotoStackSlot,
} from "./photo-stack-motion";

export type PhotoStackCardMotion = MotionBundle;

export interface PhotoStackVisibleCard {
	image: PhotoStackImage;
	index: number;
	depth: number;
	axis: "left" | "right";
}

export interface PhotoStackCardsProps {
	/** 当前索引两侧的全部后置卡。 */
	visibleCards: PhotoStackVisibleCard[];
	/** 当前顶图。 */
	current: PhotoStackImage;
	/** 当前顶图在原始列表中的索引。 */
	currentIndex: number;
	/** 舞台像素宽度，用于给新挂载的卡计算初始槽位。 */
	stackWidth: number;
	/** 用于区分同页多个 PhotoStack 的稳定前缀。 */
	layoutPrefix: string;
	/** 为媒体索引提供持久 MotionValue。 */
	motionOf: (
		image: PhotoStackImage,
		index: number,
		init?: PhotoStackSlot,
	) => PhotoStackCardMotion;
	/** 当前顶图点击回调，附带触发按钮供灯箱缩放定位。 */
	onCurrentClick: (triggerElement: HTMLButtonElement) => void;
	/** 点击两侧露出的相邻后卡时触发前后翻页。 */
	onAdjacentClick?: (direction: -1 | 1) => void;
	dragDirection: "left" | "right" | null;
	/** 是否已达到或超过拉出阈值，用于决定顶卡与目标卡层级反转。 */
	isPastThreshold?: boolean;
	/** 当前顶图的原生加载策略。 */
	currentLoading?: "eager" | "lazy";
	/** 以散开槽位与零透明度创建卡片（收拢入场：从离场位逐层归位）。 */
	scattered?: boolean;
}

/** 舞台中的后置卡与顶卡，保持拖拽逻辑和媒体标记分离。 */
export function PhotoStackCards({
	visibleCards,
	current,
	currentIndex,
	stackWidth,
	layoutPrefix,
	motionOf,
	onCurrentClick,
	onAdjacentClick,
	dragDirection,
	isPastThreshold = false,
	currentLoading,
	scattered = false,
}: PhotoStackCardsProps) {
	const currentMotion = scattered
		? motionOf(current, currentIndex, { ...getScatterSlot("top", 0, stackWidth), opacity: 0 })
		: motionOf(current, currentIndex, { x: 0, y: 0, rotate: 0, scale: 1 });

	return (
		<>
			{visibleCards.map((card) => {
				const slot = getStackSlot(card.axis, card.depth, stackWidth);
				const value = scattered
					? motionOf(card.image, card.index, {
							...getScatterSlot(card.axis, card.depth, stackWidth),
							opacity: 0,
						})
					: motionOf(card.image, card.index, {
							...slot,
							opacity: getStackCardOpacity(
								card.index,
								currentIndex,
								visibleCards.length + 1,
							),
						});
				return (
					<PhotoStackCard
						key={`${layoutPrefix}-${cardMotionKey(card.image.src, card.index)}`}
						image={card.image}
						x={value.x}
						y={value.y}
						rotate={value.rotate}
						rotateY={value.rotateY}
						scale={value.scale}
						opacity={value.opacity}
						zIndex={getDirectionalZ(
							dragDirection,
							card.axis,
							card.depth,
							isPastThreshold,
						)}
						state={card.axis}
						depth={card.depth}
						onClick={
							card.depth === 1 && onAdjacentClick
								? () => onAdjacentClick(card.axis === "left" ? -1 : 1)
								: undefined
						}
					/>
				);
			})}
			<PhotoStackCard
				key={`${layoutPrefix}-${cardMotionKey(current.src, currentIndex)}`}
				image={current}
				x={currentMotion.x}
				y={currentMotion.y}
				rotate={currentMotion.rotate}
				rotateY={currentMotion.rotateY}
				scale={currentMotion.scale}
				opacity={currentMotion.opacity}
				zIndex={isPastThreshold ? 90 : 100}
				state="current"
				depth={0}
				onClick={(event) => onCurrentClick(event.currentTarget)}
				loading={currentLoading}
			/>
		</>
	);
}
