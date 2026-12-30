import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { openFederatedDM } from "../api/federation";
import { chatKeys } from "../api/keys";
import { useCreateChatConversation } from "../api/queries";
import type { ChatUser } from "../model/types";

/** 打开和一个人的私聊，没有时建立；别的站点上的人走跨站私聊。 */
export function useOpenDirect(onOpened: (conversationID: string) => void) {
	const client = useQueryClient();
	const create = useCreateChatConversation();
	return useMutation({
		mutationFn: async (user: ChatUser) => {
			if (user.federation_id) {
				const opened = await openFederatedDM(user.federation_id);
				await client.invalidateQueries({ queryKey: chatKeys.conversations() });
				return opened.local_room_id;
			}
			const opened = await create.mutateAsync({
				kind: "direct",
				participant_ids: [user.id],
			});
			return opened.id;
		},
		onSuccess: onOpened,
		onError: (error) => toast.error("没打开私聊", { description: error.message }),
	});
}
