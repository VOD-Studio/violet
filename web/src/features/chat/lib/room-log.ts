import type { ChatUser, RoomLog } from "../model/types";

/** 慢速模式可以选的间隔，秒。 */
export const SLOW_MODES = [
	{ value: "0", label: "关" },
	{ value: "10", label: "10 秒" },
	{ value: "60", label: "1 分钟" },
	{ value: "300", label: "5 分钟" },
] as const;

/** 把一条操作记录写成一句话，自己做的写「你」。 */
export function describeRoomLog(log: RoomLog, currentUserID: string): string {
	const name = (user: ChatUser | undefined) =>
		!user
			? "已注销的人"
			: user.id === currentUserID
				? "你"
				: `${user.display_name || user.username} `;
	const actor = name(log.actor);
	const target = ` ${name(log.target)}`.replace(" 你", "你");
	const detail = log.detail ?? "";
	const turned = detail === "true" ? "打开了" : "关掉了";
	const sentence = {
		mute: () => `禁言了${target.trimEnd()}（${detail || "直到解除"}）`,
		unmute: () => `解除了${target}的禁言`,
		remove: () =>
			`移出了${target.trimEnd()}${detail.includes("clear_messages") ? "，并删掉了 TA 的消息" : ""}${detail.includes("ban") ? "，不再允许加入" : ""}`,
		unban: () => `放行了${target.trimEnd()}`,
		promote: () => `把${target}设为房管`,
		demote: () => `取消了${target}的房管`,
		transfer: () => `把房主转给了${target.trimEnd()}`,
		only_admins_speak: () => `${turned}全员禁言`,
		slow_mode: () => {
			const mode = SLOW_MODES.find(({ value }) => value === detail && value !== "0");
			return mode ? `打开了慢速模式，每 ${mode.label}能发一条` : "关掉了慢速模式";
		},
		join_approval: () => `${turned}进房审核`,
		accept_join: () => `同意${target}进来`,
		decline_join: () => `没同意${target}进来`,
		resolve_report: () => `处理了对${target}的举报`,
	}[log.action];
	return `${actor}${sentence?.() ?? "改了设置"}`;
}
