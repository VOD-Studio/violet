import { SpringHeight } from "@shared/ui/spring-height";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { WaterButton, WaterInput } from "@violet/ui";
import { useState } from "react";
import { toast } from "sonner";
import { changeFederation } from "../../api/federation";
import { chatKeys } from "../../api/keys";
import { useRenameChatConversation } from "../../api/queries";
import type { ChatConversation } from "../../model/types";

const HEADING = "mt-4.5 mb-0.5 text-sm font-semibold text-muted-foreground";

/** 群主管群：改名字、连别的站点。 */
export function RoomSettings({ conversation }: { conversation: ChatConversation }) {
	return (
		<>
			<RoomName conversation={conversation} />
			{conversation.federation && <Federation conversation={conversation} />}
		</>
	);
}

function RoomName({ conversation }: { conversation: ChatConversation }) {
	const [title, setTitle] = useState(conversation.title);
	const rename = useRenameChatConversation();
	const name = title.trim();
	const changed = name !== "" && name !== conversation.title;
	return (
		<>
			<h4 className={HEADING}>群名</h4>
			<form
				className="flex items-center gap-2 pt-1.5"
				onSubmit={(event) => {
					event.preventDefault();
					if (!changed || rename.isPending) return;
					rename.mutate(
						{ id: conversation.id, title: name },
						{ onError: () => toast.error("名字没改成，看看网络再试一次") },
					);
				}}
			>
				<WaterInput
					className="min-w-0 flex-1"
					aria-label="群名"
					maxLength={80}
					value={title}
					onChange={(event) => setTitle(event.target.value)}
				/>
				<WaterButton type="submit" size="sm" disabled={!changed} loading={rename.isPending}>
					改名
				</WaterButton>
			</form>
		</>
	);
}

function Federation({ conversation }: { conversation: ChatConversation }) {
	const [asking, setAsking] = useState(false);
	const client = useQueryClient();
	const connected = conversation.federation?.federated === true;
	const change = useMutation({
		mutationFn: () => changeFederation(conversation.id, !connected),
		onSuccess: async () => {
			await Promise.all([
				client.invalidateQueries({ queryKey: chatKeys.conversation(conversation.id) }),
				client.invalidateQueries({ queryKey: chatKeys.conversations() }),
			]);
			setAsking(false);
		},
		onError: (error) =>
			toast.error(connected ? "没断开" : "没打开", { description: error.message }),
	});
	return (
		<>
			<h4 className={HEADING}>跨站</h4>
			<SpringHeight className="-mx-1 px-1">
				<p className="py-1.5 text-[13px]/normal text-muted-foreground">
					{!connected
						? "打开以后，能邀请别的站点上的人。从打开那一刻的消息开始同步。"
						: asking
							? "断开以后这个群就归档了，大家还能翻以前的消息，不能再说话，也不能再连上。"
							: "已经打开。在成员里点「邀请人进来」，可以用跨站地址拉别的站点上的人。"}
				</p>
				<div className="flex gap-2">
					{asking && (
						<WaterButton
							className="flex-1"
							variant="soft"
							disabled={change.isPending}
							onClick={() => setAsking(false)}
						>
							先不了
						</WaterButton>
					)}
					<WaterButton
						className="flex-1"
						variant={asking ? "danger" : "soft"}
						loading={change.isPending}
						onClick={() => (connected && !asking ? setAsking(true) : change.mutate())}
					>
						{!connected ? "打开跨站" : asking ? "断开并归档" : "断开跨站"}
					</WaterButton>
				</div>
			</SpringHeight>
		</>
	);
}
