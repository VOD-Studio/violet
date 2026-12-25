import { useImageRetry } from "@shared/hooks/use-image-retry";
import { cn } from "cn";
import { motion } from "motion/react";
import type { PhotoStackImage } from "./photo-stack";
import type { CardFlight } from "./photo-stack-flight";
import type { MotionBundle } from "./photo-stack-motion";

export interface PhotoStackCardProps {
	/** 媒体资源。 */
	image: PhotoStackImage;
	/** 在原始列表中的索引。 */
	index: number;
	/** 堆叠槽位的位移、旋转、缩放与透明度，铺成网格后不生效。 */
	motion: MotionBundle;
	/** 展开与收起途中叠加的位移与尺寸，静止时与卡片重合。 */
	flight: CardFlight;
	/** 左右各留 4%，给扇形露边让出位置。 */
	inset: boolean;
	/** 堆叠层级。 */
	zIndex: number;
	/** 当前卡或左右后置卡。 */
	state: "current" | "left" | "right";
	/** 后置深度，顶卡为 0。 */
	depth: number;
	/** 已铺成网格。 */
	expanded: boolean;
	/** 正在展开或收起。 */
	flying: boolean;
	/** 深层后卡不传，保持不可交互。 */
	onClick?: (triggerElement: HTMLButtonElement) => void;
	loading?: "eager" | "lazy";
}

/**
 * 一张照片。外层按钮决定它停在堆叠槽位还是网格格子里，内层只负责两者之间的过渡，
 * 因此展开、收起和翻页都不会重建图片节点。
 */
export function PhotoStackCard({
	image,
	index,
	motion: slot,
	flight,
	inset,
	zIndex,
	state,
	depth,
	expanded,
	flying,
	onClick,
	loading,
}: PhotoStackCardProps) {
	const load = useImageRetry();
	/** 自动重试用完后，点这张照片时再取一次。 */
	const reload = () => {
		if (load.failed) load.retry();
	};
	return (
		<motion.button
			type="button"
			className={cn(
				"rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
				expanded
					? "relative aspect-square min-w-0"
					: cn("absolute inset-y-0", inset ? "left-[4%] w-[92%]" : "left-0 w-full"),
				onClick && (expanded || state !== "current") && "cursor-pointer",
			)}
			style={
				expanded
					? {
							// 逐项写明静止值：motion 不会还原从 style 里移除的透明度。
							x: 0,
							y: 0,
							rotate: 0,
							rotateY: 0,
							scale: 1,
							opacity: 1,
							zIndex: flying ? zIndex : "auto",
						}
					: {
							x: slot.x,
							y: slot.y,
							rotate: slot.rotate,
							rotateY: slot.rotateY,
							scale: slot.scale,
							opacity: slot.opacity,
							zIndex,
							transformOrigin: "50% 50%",
							transformPerspective: 900,
						}
			}
			disabled={!onClick}
			aria-label={expanded ? `查看第 ${index + 1} 张图片` : undefined}
			data-card-index={index}
			data-card-state={state}
			data-card-depth={depth}
			data-card-z={zIndex}
			data-stack-step={
				expanded
					? undefined
					: state === "current"
						? 0
						: depth === 1
							? state === "left"
								? -1
								: 1
							: undefined
			}
			// 堆叠时舞台会捕获指针，点按到不了这里的 click
			onPointerDown={reload}
			onClick={
				onClick
					? (event) => {
							reload();
							onClick(event.currentTarget);
						}
					: undefined
			}
		>
			<motion.span
				className={cn(
					"absolute left-0 top-0 block overflow-hidden rounded-lg border border-edge-hairline bg-background transition-shadow duration-300",
					expanded ? "shadow-none" : "shadow-md",
				)}
				style={{
					x: flight.x,
					y: flight.y,
					rotate: flight.rotate,
					width: flight.width,
					height: flight.height,
					opacity: flight.opacity,
				}}
			>
				<img
					key={load.attempt}
					onError={load.onError}
					src={image.src}
					alt={image.alt ?? ""}
					loading={loading ?? (state === "current" ? "eager" : "lazy")}
					draggable={false}
					className={cn("size-full object-cover", load.waiting && "invisible")}
				/>
			</motion.span>
		</motion.button>
	);
}
