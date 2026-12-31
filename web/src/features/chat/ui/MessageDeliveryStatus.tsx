import type { UploadStep } from "@shared/lib/image-upload-task";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@violet/ui";
import { useId } from "react";
import { MEDIA_LABELS } from "../lib/message-delivery-error";
import type { OutgoingMessage } from "../model/chat-outbox";
import styles from "./MessageDeliveryStatus.module.css";

/** 气泡旁的发送状态：一滴水慢慢涨满，失败时换成重发按钮，仍复用原草稿和幂等键。 */
export interface MessageDeliveryStatusProps {
	sending: Pick<OutgoingMessage, "status" | "progress" | "step" | "error">;
	mediaKind?: keyof typeof MEDIA_LABELS;
	onRetry?: () => void;
}

export function MessageDeliveryStatus({
	sending,
	mediaKind = "image",
	onRetry,
}: MessageDeliveryStatusProps) {
	const reasonID = useId();
	// 字节发完后服务器还要处理一会儿，停在 100% 会像卡住
	const uploading = sending.status === "uploading" && sending.progress < 100;
	const reason = sending.error ?? "消息发送失败，请稍后重试";
	return (
		<div
			className="flex h-6.5 items-center gap-1 text-xs whitespace-nowrap text-muted-foreground"
			role="status"
			aria-live="polite"
			aria-busy={sending.status !== "failed" || undefined}
		>
			{sending.status === "failed" ? (
				<>
					<span id={reasonID} className="sr-only">
						{reason}
					</span>
					<TooltipProvider>
						<Tooltip>
							<TooltipTrigger asChild>
								<button
									type="button"
									className="relative flex h-8 items-center gap-1.5 rounded-full text-[13px] font-semibold text-destructive after:absolute after:-inset-x-2 after:-inset-y-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
									aria-label={onRetry ? "重新发送" : "查看发送失败原因"}
									aria-describedby={reasonID}
									onClick={onRetry}
								>
									<span
										aria-hidden="true"
										className="grid size-5 place-items-center rounded-full bg-destructive text-destructive-foreground"
									>
										!
									</span>
									{onRetry ? "重发" : "没有发出去"}
								</button>
							</TooltipTrigger>
							<TooltipContent>{reason}</TooltipContent>
						</Tooltip>
					</TooltipProvider>
				</>
			) : (
				<>
					<SendingDrop level={uploading ? sending.progress / 100 : undefined} />
					{uploading && (
						<span aria-hidden="true" className="tabular-nums">
							{sending.step ? uploadStepLabel(sending.step) : `${sending.progress}%`}
						</span>
					)}
					<span className="sr-only">
						{uploading && sending.step
							? `视频${uploadStepLabel(sending.step)}`
							: uploading
								? `${MEDIA_LABELS[mediaKind]}上传中 ${sending.progress}%`
								: "发送中"}
					</span>
				</>
			)}
		</div>
	);
}

/** 例如「正在压缩 40%」。 */
export function uploadStepLabel({ kind, percent }: UploadStep) {
	return `${kind === "compress" ? "正在压缩" : "正在上传"} ${percent}%`;
}

const DROP = "M5.5 1.2C8 4.4 10 6.6 10 9a4.5 4.5 0 0 1-9 0c0-2.4 2-4.6 4.5-7.8z";

/** 上传时按进度涨水，没有进度时自己慢慢涨到接近满。 */
function SendingDrop({ level }: { level?: number }) {
	const clip = useId();
	return (
		<svg
			aria-hidden="true"
			className="h-3.5 w-2.75 shrink-0 text-primary"
			fill="none"
			viewBox="0 0 11 14"
		>
			<clipPath id={clip}>
				<rect
					className={level === undefined ? styles.rising : styles.level}
					height="14"
					style={
						level === undefined
							? undefined
							: { transform: `translateY(${(1 - level) * 13}px)` }
					}
					width="11"
				/>
			</clipPath>
			<path d={DROP} stroke="currentColor" strokeWidth="1.3" />
			<path clipPath={`url(#${clip})`} d={DROP} fill="currentColor" />
		</svg>
	);
}
