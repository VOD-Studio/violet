import type { PhotoStackImage } from "./photo-stack";
import { PhotoStackCard } from "./photo-stack-card";
import type { CardFlight } from "./photo-stack-flight";
import {
	cardMotionKey,
	getDirectionalZ,
	getScatterSlot,
	getStackCardOpacity,
	getStackSlot,
	type MotionBundle,
	type PhotoStackSlot,
	type StackArrangement,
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
	/** 后置卡的摆法。 */
	arrangement: StackArrangement;
	/** 用于区分同页多个 PhotoStack 的稳定前缀。 */
	layoutPrefix: string;
	/** 为媒体索引提供持久 MotionValue。 */
	motionOf: (
		image: PhotoStackImage,
		index: number,
		init?: PhotoStackSlot,
	) => PhotoStackCardMotion;
	/** 为媒体索引提供展开与收起途中的位移层。 */
	flightOf: (index: number) => CardFlight;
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
	/** 已铺成网格：卡片按文档流占格，不再使用堆叠槽位。 */
	expanded?: boolean;
	/** 正在展开或收起，途中保留堆叠层级。 */
	flying?: boolean;
	/** 点击网格中的图片；不传时网格图片不可点击。 */
	onGridClick?: (index: number, triggerElement: HTMLButtonElement) => void;
}

/**
 * 舞台中的全部卡片。
 *
 * 始终按原始顺序放在同一个列表里，只靠 z-index 分层：顶卡与后卡若分开渲染，
 * 换层时 React 会重建节点，图片随之重新加载。
 */
export function PhotoStackCards({
	visibleCards,
	current,
	currentIndex,
	stackWidth,
	arrangement,
	layoutPrefix,
	motionOf,
	flightOf,
	onCurrentClick,
	onAdjacentClick,
	dragDirection,
	isPastThreshold = false,
	currentLoading,
	scattered = false,
	expanded = false,
	flying = false,
	onGridClick,
}: PhotoStackCardsProps) {
	const total = visibleCards.length + 1;
	const cards = [
		...visibleCards,
		{ image: current, index: currentIndex, depth: 0, axis: "top" as const },
	].sort((a, b) => a.index - b.index);

	return cards.map(({ image, index, depth, axis }) => {
		const isTop = axis === "top";
		const rest: PhotoStackSlot = isTop
			? { x: 0, y: 0, rotate: 0, scale: 1 }
			: {
					...getStackSlot(axis, depth, stackWidth, arrangement),
					opacity: getStackCardOpacity(index, currentIndex, total),
				};
		const value = motionOf(
			image,
			index,
			scattered ? { ...getScatterSlot(axis, depth, stackWidth), opacity: 0 } : rest,
		);
		const zIndex = isTop
			? isPastThreshold
				? 90
				: 100
			: getDirectionalZ(dragDirection, axis, depth, isPastThreshold);
		const stackClick = isTop
			? onCurrentClick
			: depth === 1 && onAdjacentClick
				? () => onAdjacentClick(axis === "left" ? -1 : 1)
				: undefined;
		const gridClick = onGridClick
			? (trigger: HTMLButtonElement) => onGridClick(index, trigger)
			: undefined;
		return (
			<PhotoStackCard
				key={`${layoutPrefix}-${cardMotionKey(image.src, index)}`}
				image={image}
				index={index}
				motion={value}
				flight={flightOf(index)}
				inset={arrangement === "fan"}
				zIndex={zIndex}
				state={isTop ? "current" : axis}
				depth={depth}
				expanded={expanded}
				flying={flying}
				onClick={expanded ? gridClick : stackClick}
				loading={isTop ? currentLoading : undefined}
			/>
		);
	});
}
