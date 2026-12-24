import { getClientThemeState } from "@shared/lib/theme-preference";
import {
	Button,
	FlowerBloom,
	iconProps,
	SEASON_FLOWER,
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@violet/ui";
import { CircleAlert, RotateCw } from "lucide-react";
import { useId } from "react";
import { MEDIA_LABELS } from "../lib/message-delivery-error";
import type { OutgoingMessage } from "../model/chat-outbox";

/** 气泡左下角的发送状态，失败时在同一位置换成重新发送按钮，仍复用原草稿和幂等键。 */
export interface MessageDeliveryStatusProps {
	sending: Pick<OutgoingMessage, "status" | "progress" | "error">;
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
			className="flex min-h-5 max-w-full flex-col items-center gap-0.5 text-[11px] leading-4 text-muted-foreground"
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
								<Button
									variant="ghost"
									size="sm"
									className="size-7 rounded-full p-0 bg-destructive/10 text-destructive hover:bg-destructive/20 hover:text-destructive pointer-coarse:relative pointer-coarse:after:absolute pointer-coarse:after:-inset-2"
									aria-label={onRetry ? "重新发送" : "查看发送失败原因"}
									aria-describedby={reasonID}
									onClick={onRetry}
								>
									{onRetry ? (
										<RotateCw {...iconProps(16)} />
									) : (
										<CircleAlert {...iconProps(16)} />
									)}
								</Button>
							</TooltipTrigger>
							<TooltipContent>{reason}</TooltipContent>
						</Tooltip>
					</TooltipProvider>
				</>
			) : (
				<>
					<FlowerBloom
						kind={SEASON_FLOWER[getClientThemeState().preset]}
						size={20}
						variant="solid"
						tone="season"
						aria-hidden="true"
					/>
					{uploading && <span aria-hidden="true">{sending.progress}%</span>}
					<span className="sr-only">
						{uploading
							? `${MEDIA_LABELS[mediaKind]}上传中 ${sending.progress}%`
							: "发送中"}
					</span>
				</>
			)}
		</div>
	);
}
