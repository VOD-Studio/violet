import { cn } from "cn";
import { Download } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { VideoError } from "../types/video-preview-types";
import { VideoGlyph } from "./VideoGlyph";

const PETALS = [0, 60, 120, 180, 240, 300];
const PILL =
	"pointer-events-auto inline-flex h-9 items-center gap-1.5 rounded-full bg-(--image-overlay-foreground)/15 px-3.5 text-sm font-medium transition-colors hover:bg-(--image-overlay-foreground)/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current";

export interface VideoCenterProps {
	compact: boolean;
	/** 要显示的内容，空串时中间什么都不放。 */
	show: "play" | "replay" | "wait" | "error" | "";
	error: VideoError | null;
	url: string;
	name?: string;
	onPlay: () => void;
	onRetry: () => void;
}

/** 画面正中：没播放时是播放键，等数据时花瓣依次张开，放不出来时说明原因。 */
export function VideoCenter({
	compact,
	show,
	error,
	url,
	name,
	onPlay,
	onRetry,
}: VideoCenterProps) {
	const still = useReducedMotion();
	const disc = cn(
		"grid place-items-center rounded-full bg-(--image-overlay-strong) text-(--image-overlay-foreground)",
		compact ? "size-13" : "size-18",
	);
	const glyph = compact ? "size-7" : "size-10";
	return (
		<div className="pointer-events-none absolute inset-0 grid place-items-center">
			<AnimatePresence initial={false}>
				{show && (
					<motion.div
						key={show === "replay" ? "play" : show}
						className="col-start-1 row-start-1 grid place-items-center"
						initial={still ? { opacity: 0 } : { opacity: 0, scale: 0.7 }}
						animate={{
							opacity: 1,
							scale: 1,
							transition:
								show === "wait"
									? // 一闪而过的等待不显示
										{ delay: 0.3, duration: 0.2 }
									: { type: "spring", stiffness: 520, damping: 30 },
						}}
						exit={{
							opacity: 0,
							scale: still ? 1 : show === "wait" ? 0.8 : 1.25,
							transition: { duration: 0.18 },
						}}
					>
						{show === "error" ? (
							<div
								role="alert"
								className={cn(
									"flex max-w-72 flex-col items-center gap-3 rounded-2xl bg-(--image-overlay-strong) text-center text-(--image-overlay-foreground)",
									compact ? "mx-2 p-3" : "p-5",
								)}
							>
								<p className="text-sm">
									{error === "unsupported"
										? "浏览器不支持播放这种格式，可以下载后观看"
										: "视频加载失败"}
								</p>
								{error === "unsupported" ? (
									<a href={url} download={name ?? true} className={PILL}>
										<Download aria-hidden="true" className="size-4" />
										下载
									</a>
								) : (
									<button type="button" onClick={onRetry} className={PILL}>
										<VideoGlyph shape="replay" className="size-4" />
										重试
									</button>
								)}
							</div>
						) : show === "wait" ? (
							<div role="status" aria-label="正在加载视频" className={disc}>
								<svg aria-hidden="true" viewBox="0 0 24 24" className={glyph}>
									<g className="vp-bloom">
										{PETALS.map((turn, i) => (
											<g key={turn} transform={`rotate(${turn} 12 12)`}>
												<ellipse
													className="vp-petal"
													style={{ animationDelay: `${i * -0.2}s` }}
													cx="12"
													cy="6.2"
													rx="2.4"
													ry="4.2"
													fill="currentColor"
												/>
											</g>
										))}
									</g>
								</svg>
							</div>
						) : (
							<button
								type="button"
								aria-label={show === "replay" ? "重播" : "播放"}
								onClick={onPlay}
								className={cn(
									disc,
									"pointer-events-auto transition-transform hover:scale-106 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--image-overlay-foreground) active:scale-95",
								)}
							>
								<VideoGlyph shape={show} className={glyph} />
							</button>
						)}
					</motion.div>
				)}
			</AnimatePresence>
		</div>
	);
}
