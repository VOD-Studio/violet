import type { ChatUser } from "../model/types";

const COLORS = 4;

/** 同一个人的名字每次都是同一种颜色，方便在群聊里一眼认出来。 */
export function senderNameColor(user: Pick<ChatUser, "id">): string {
	let hash = 0;
	for (let i = 0; i < user.id.length; i++) hash = (hash * 31 + user.id.charCodeAt(i)) >>> 0;
	return `var(--lake-name-${hash % COLORS}, var(--foreground))`;
}
