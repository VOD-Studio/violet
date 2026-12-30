import { WaterButton } from "@violet/ui";
import { Archive, UserMinus, VolumeX } from "lucide-react";
import { toast } from "sonner";
import { useLeaveChatConversation } from "../api/queries";
import { useOpenDirect } from "../hooks/use-open-direct";
import type { SpeakingBlock } from "../lib/speaking-block";
import type { ChatConversation, ChatMember } from "../model/types";
import { ComposerGate, SilenceCountdown } from "./ComposerGate";

export interface BlockedComposerProps {
	block: SpeakingBlock;
	conversation: ChatConversation;
	me: ChatMember | undefined;
	onOpenConversation?: (id: string) => void;
	/** 从列表拿掉以后。 */
	onDismissed: () => void;
}

/** 不能说话时输入栏的位置写明原因和能做的事。 */
export function BlockedComposer({
	block,
	conversation,
	me,
	onOpenConversation,
	onDismissed,
}: BlockedComposerProps) {
	const leave = useLeaveChatConversation();
	const direct = useOpenDirect((id) => onOpenConversation?.(id));
	const { owner, removed } = conversation;
	if (block === "removed") {
		const by = removed?.by;
		return (
			<ComposerGate
				icon={UserMinus}
				title={by ? `你被 ${by.display_name || by.username} 移出了房间` : "你被移出了房间"}
				detail="之前的消息还能看，新的收不到了"
				action={
					<WaterButton
						size="sm"
						variant="soft"
						loading={leave.isPending}
						onClick={() =>
							leave.mutate(conversation.id, {
								onSuccess: onDismissed,
								onError: (error) =>
									toast.error("没拿掉", { description: error.message }),
							})
						}
					>
						从列表拿掉
					</WaterButton>
				}
			/>
		);
	}
	if (block === "admins") {
		return (
			<ComposerGate
				icon={VolumeX}
				title="现在只有房主和房管能说话"
				detail="还能看消息，点回应要等解除"
			/>
		);
	}
	if (block === "silenced") {
		return (
			<ComposerGate
				icon={VolumeX}
				title={
					me?.silenced_until ? (
						<>
							你被禁言了，
							<SilenceCountdown key={me.silenced_until} until={me.silenced_until} />
						</>
					) : (
						"你被禁言了"
					)
				}
				detail={
					me?.silenced_reason
						? `原因：${me.silenced_reason}`
						: me?.silenced_until
							? "到时间自动解除"
							: "一直不能说话，等管理员解除"
				}
				action={
					conversation.kind === "room" &&
					onOpenConversation &&
					owner.id !== me?.user.id && (
						<WaterButton
							size="sm"
							variant="soft"
							loading={direct.isPending}
							onClick={() => direct.mutate(owner)}
						>
							问问房主
						</WaterButton>
					)
				}
			/>
		);
	}
	return (
		<ComposerGate
			icon={Archive}
			title="这里归档了"
			detail={
				conversation.federation?.read_only
					? "跨站已经断开，还能翻以前的消息，不能再说话"
					: "还能翻以前的消息，不能再说话"
			}
		/>
	);
}
