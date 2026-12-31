import { Button, iconProps } from "@violet/ui";
import { Download, X } from "lucide-react";
import {
	AnimatePresence,
	animate,
	type MotionStyle,
	motion,
	useDragControls,
	useMotionValue,
	usePresence,
	useReducedMotion,
	useTransform,
} from "motion/react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { VideoSnapshot, VideoSource } from "../types/video-preview-types";
import { VideoPlayer } from "./VideoPlayer";

export interface VideoLightboxItem {
	url: string;
	/** 能选的清晰度，见 VideoPlayer。 */
	sources?: readonly VideoSource[];
	name?: string;
	poster?: string;
	width?: number;
	height?: number;
}

export interface VideoLightboxProps {
	/** 为空时关闭。 */
	video: VideoLightboxItem | null;
	/** 从小窗口放大时的现场，缺省时从头播放并从中间淡入。 */
	snapshot?: VideoSnapshot | null;
	onClose: () => void;
}

const SPRING = { type: "spring", stiffness: 380, damping: 36 } as const;
const TOOL = "size-11 text-foreground hover:bg-muted sm:size-10";
/** 往下拖过这么远，或松手时足够快，就关闭。 */
const CLOSE_DISTANCE = 110;
const CLOSE_VELOCITY = 700;

/** 视频大窗口：从小窗口的位置放大，关闭时收回原处，并把放到的位置和播放状态还给它。 */
export function VideoLightbox({ video, snapshot, onClose }: VideoLightboxProps) {
	return (
		<AnimatePresence>
			{video && (
				<LightboxDialog key="video" video={video} snapshot={snapshot} onClose={onClose} />
			)}
		</AnimatePresence>
	);
}

function LightboxDialog({
	video,
	snapshot,
	onClose,
}: VideoLightboxProps & { video: VideoLightboxItem }) {
	const [isPresent, safeToRemove] = usePresence();
	const still = useReducedMotion();
	const stageRef = useRef<HTMLDivElement>(null);
	const time = useRef(snapshot?.time ?? 0);
	const playing = useRef(snapshot?.playing ?? true);
	const [ratio, setRatio] = useState(
		snapshot?.ratio ??
			(video.width && video.height ? video.width / video.height : undefined) ??
			16 / 9,
	);
	const x = useMotionValue(0);
	const y = useMotionValue(0);
	const scale = useMotionValue(1);
	const shown = useMotionValue(0);
	const chrome = useTransform([shown, y], ([opacity, offset]: number[]) =>
		Math.max(0, opacity - Math.min(Math.abs(offset) / 420, 0.7)),
	);
	const drag = useDragControls();
	const origin = snapshot?.origin;

	/** 小窗口此刻的位置换算成大窗口的位移与缩放；看不到它时从中间淡入淡出。 */
	const placement = useCallback(() => {
		const stage = stageRef.current;
		const rect = origin?.isConnected ? origin.getBoundingClientRect() : undefined;
		if (
			still ||
			!stage ||
			!rect ||
			rect.width === 0 ||
			rect.bottom < 0 ||
			rect.top > window.innerHeight
		)
			return null;
		// 手机上大窗口铺满屏幕，画面只占其中一部分
		const width = Math.min(stage.offsetWidth, stage.offsetHeight * ratio);
		return {
			x: rect.left + rect.width / 2 - window.innerWidth / 2,
			y: rect.top + rect.height / 2 - window.innerHeight / 2,
			scale: rect.width / width,
		};
	}, [origin, still, ratio]);

	const placementRef = useRef(placement);
	placementRef.current = placement;
	useLayoutEffect(() => {
		const from = placementRef.current();
		x.set(from?.x ?? 0);
		y.set(from?.y ?? 0);
		scale.set(from?.scale ?? 0.96);
		const running = [
			animate(x, 0, SPRING),
			animate(y, 0, SPRING),
			animate(scale, 1, SPRING),
			animate(shown, 1, { duration: 0.22 }),
		];
		return () => {
			for (const animation of running) animation.stop();
		};
	}, [x, y, scale, shown]);
	useEffect(() => {
		if (isPresent) return;
		// 先对好画面，收回原处后再接着放，两边不会同时出声
		snapshot?.resume(time.current, false);
		const to = placementRef.current();
		const options = { duration: still ? 0 : 0.26, ease: [0.3, 0.7, 0.2, 1] } as const;
		if (to) {
			animate(x, to.x, options);
			animate(y, to.y, options);
			animate(scale, to.scale, options);
		}
		const fade = animate(shown, 0, {
			...options,
			onComplete: () => {
				if (playing.current) snapshot?.resume(time.current, true);
				safeToRemove();
			},
		});
		return () => fade.stop();
	}, [isPresent, safeToRemove, snapshot, still, x, y, scale, shown]);

	return (
		<DialogPrimitive.Root open={isPresent} onOpenChange={(open) => !open && onClose()}>
			<DialogPrimitive.Portal forceMount>
				<DialogPrimitive.Overlay forceMount asChild>
					<motion.div
						className="fixed inset-0 z-(--layer-float) bg-background"
						style={{ opacity: chrome }}
					/>
				</DialogPrimitive.Overlay>
				<DialogPrimitive.Content
					forceMount
					aria-describedby={undefined}
					inert={!isPresent}
					onEscapeKeyDown={(event) => {
						// 菜单开着时先收菜单
						if (stageRef.current?.querySelector('[aria-expanded="true"]'))
							event.preventDefault();
					}}
					onOpenAutoFocus={(event) => {
						event.preventDefault();
						stageRef.current
							?.querySelector<HTMLElement>("[data-video-player]")
							?.focus({ preventScroll: true });
					}}
					onCloseAutoFocus={(event) => {
						event.preventDefault();
						origin
							?.querySelector<HTMLElement>("button")
							?.focus({ preventScroll: true });
					}}
					className="fixed inset-0 z-(--layer-float) grid place-items-center overflow-hidden outline-none"
					onClick={(event) => event.target === event.currentTarget && onClose()}
				>
					<DialogPrimitive.Title className="sr-only">
						{video.name ?? "视频"}
					</DialogPrimitive.Title>
					<motion.div
						ref={stageRef}
						drag="y"
						dragControls={drag}
						dragListener={false}
						dragSnapToOrigin
						dragElastic={0.7}
						dragConstraints={{ top: 0, bottom: 0 }}
						onDragEnd={(_, info) => {
							if (
								Math.abs(info.offset.y) > CLOSE_DISTANCE ||
								Math.abs(info.velocity.y) > CLOSE_VELOCITY
							)
								onClose();
						}}
						className="size-full sm:aspect-(--ratio) sm:h-auto sm:w-[min(100vw-8rem,(100dvh-7rem)*var(--ratio))] sm:overflow-hidden sm:rounded-2xl sm:shadow-soft"
						style={{ x, y, scale, "--ratio": ratio } as MotionStyle}
						data-video-stage
					>
						<VideoPlayer
							bare
							className="size-full pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:p-0"
							url={video.url}
							sources={video.sources}
							name={video.name}
							poster={video.poster}
							frame={snapshot?.frame}
							startAt={snapshot?.time}
							autoPlay={snapshot?.playing ?? true}
							onMetadata={({ width, height }) => setRatio(width / height)}
							onTime={(value) => {
								time.current = value;
							}}
							onPlayingChange={(value) => {
								playing.current = value;
							}}
							onSurfacePointerDown={(event) =>
								event.pointerType !== "mouse" && drag.start(event)
							}
						/>
					</motion.div>
					<motion.div
						style={{ opacity: chrome }}
						className="absolute top-[max(0.5rem,env(safe-area-inset-top))] right-2 flex items-center rounded-full bg-sheet-translucent shadow-soft backdrop-blur-md sm:top-4 sm:right-4"
					>
						<Button
							asChild
							iconOnly
							variant="ghost"
							className={TOOL}
							aria-label="下载视频"
						>
							<a href={video.url} download={video.name ?? true} title="下载">
								<Download {...iconProps(18)} />
							</a>
						</Button>
						<Button
							iconOnly
							variant="ghost"
							className={TOOL}
							aria-label="关闭"
							title="关闭"
							onClick={onClose}
						>
							<X {...iconProps(20)} />
						</Button>
					</motion.div>
				</DialogPrimitive.Content>
			</DialogPrimitive.Portal>
		</DialogPrimitive.Root>
	);
}
