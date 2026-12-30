import { expect, it } from "vitest";
import type { ChatConversation, ChatMember, ChatUser, RoomLog } from "../../model/types";
import { describeRoomLog } from "../room-log";
import { speakingBlock } from "../speaking-block";

const user = (id: string): ChatUser => ({
	id,
	username: id,
	display_name: id,
	avatar_url: "",
});
const log = (action: RoomLog["action"], detail?: string): RoomLog => ({
	id: 1,
	actor: user("阿青"),
	action,
	target: user("小满"),
	detail,
	created_at: "",
});

it("操作记录写成一句话，自己写「你」", () => {
	expect(describeRoomLog(log("remove", "clear_messages,ban"), "阿青")).toBe(
		"你移出了 小满，并删掉了 TA 的消息，不再允许加入",
	);
	expect(describeRoomLog(log("demote"), "小满")).toBe("阿青 取消了你的房管");
	expect(describeRoomLog(log("slow_mode", "60"), "阿青")).toBe(
		"你打开了慢速模式，每 1 分钟能发一条",
	);
	expect(describeRoomLog(log("slow_mode", "0"), "阿青")).toBe("你关掉了慢速模式");
	expect(describeRoomLog({ ...log("only_admins_speak", "true"), actor: undefined }, "x")).toBe(
		"已注销的人打开了全员禁言",
	);
});

it("不能说话的原因按要紧的先说，房主和房管不受全员禁言限制", () => {
	const room = { id: "c", kind: "room", only_admins_speak: true } as ChatConversation;
	const me = (role: ChatMember["role"]) => ({ role }) as ChatMember;
	expect(speakingBlock(room, me("member"), false)).toBe("admins");
	expect(speakingBlock(room, me("admin"), false)).toBeUndefined();
	expect(speakingBlock(room, me("member"), true)).toBe("silenced");
	expect(speakingBlock({ ...room, removed: { at: "" } }, undefined, false)).toBe("removed");
	expect(speakingBlock({ ...room, archived_at: "x" }, me("owner"), false)).toBe("archived");
});
