import type { ChatMessage, ChatReadPosition } from "./types";

type Position = Pick<ChatReadPosition, "last_message_id" | "last_message_at">;

/** 按时间先后比较。服务端给到微秒，`Date` 只到毫秒，毫秒相同时要再比小数部分。 */
function compareTime(a: string, b: string): number {
	const order = Date.parse(a) - Date.parse(b);
	if (order !== 0) return order;
	const fraction = (time: string) => (/\.(\d+)/.exec(time)?.[1] ?? "").padEnd(9, "0");
	return fraction(a).localeCompare(fraction(b));
}

/** 是否读到了这个位置：时间在后，或同一时刻而消息 ID 不更小。与服务端的未读计数同一口径。 */
function reached(position: Position, id: string, at: string): boolean {
	if (!position.last_message_id || !position.last_message_at) return false;
	const order = compareTime(position.last_message_at, at);
	return order > 0 || (order === 0 && position.last_message_id >= id);
}

/** 新位置是否更靠后；事件可能乱序或重复到达。 */
export function isLaterPosition(next: Position, current: Position): boolean {
	return (
		Boolean(next.last_message_id && next.last_message_at) &&
		!reached(current, next.last_message_id ?? "", next.last_message_at ?? "")
	);
}

/** 读过这条消息的其他成员，最近标记的在前。 */
export function readersOf(
	message: ChatMessage,
	positions: readonly ChatReadPosition[],
): ChatReadPosition[] {
	return positions
		.filter(
			(position) =>
				position.user.id !== message.sender.id &&
				reached(position, message.id, message.created_at),
		)
		.sort((a, b) => Date.parse(b.read_at ?? "") - Date.parse(a.read_at ?? ""));
}

/**
 * 每个成员停在自己读到的最后一条「我发的」消息旁。
 *
 * @param messages - 按时间先后排列的消息
 * @returns 消息 ID 到停在那里的成员
 */
export function readerMarkers(
	messages: readonly ChatMessage[],
	positions: readonly ChatReadPosition[],
	currentUserID: string,
): Map<string, ChatReadPosition[]> {
	const markers = new Map<string, ChatReadPosition[]>();
	const mine = messages
		.filter(
			(message) =>
				message.sender.id === currentUserID &&
				!message.is_deleted &&
				message.type !== "system",
		)
		.reverse();
	for (const position of positions) {
		if (position.user.id === currentUserID) continue;
		const stop = mine.find((message) => reached(position, message.id, message.created_at));
		if (!stop) continue;
		const here = markers.get(stop.id);
		if (here) here.push(position);
		else markers.set(stop.id, [position]);
	}
	return markers;
}
