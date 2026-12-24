import { renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { ChatBotCommands, ChatMember } from "../../model/types";
import { toCommandCandidates, useCommandCandidates } from "../use-command-candidates";

const queries = vi.hoisted(() => ({
	members: [] as Partial<ChatMember>[],
	useChatBotCommands: vi.fn(),
}));
vi.mock("../../api/queries", () => ({
	useChatMembers: () => ({ data: queries.members }),
	useChatBotCommands: queries.useChatBotCommands,
}));

const mofu = { id: "b1", username: "mofu", display_name: "Mofu", avatar_url: "", is_bot: true };
const local: ChatBotCommands = {
	bot: mofu,
	commands: [
		{ name: "draw", source: "百宝箱" },
		{ name: "quiet", requires_mention: true },
	],
};
const remote: ChatBotCommands = {
	bot: { ...mofu, id: "b2", display_name: "", federation_id: "mofu@site-b.example" },
	commands: [{ name: "draw", source: "百宝箱" }],
};

beforeEach(() => {
	queries.useChatBotCommands.mockReset().mockReturnValue({ data: [local], isLoading: false });
});

it("写明来自哪个插件，多个机器人时带上名字", () => {
	expect(toCommandCandidates([local]).map((item) => item.source)).toEqual(["百宝箱", "Mofu"]);
	const both = toCommandCandidates([local, remote]);
	expect(both.map((item) => item.source)).toEqual(["百宝箱 · Mofu", "Mofu", "百宝箱 · mofu"]);
	expect(new Set(both.map((item) => item.id)).size).toBe(3);
	expect(both[1]).toMatchObject({
		requiresMention: true,
		owner: { id: "b1", username: "mofu", displayName: "Mofu" },
	});
});

it("会话里有能发言的机器人，且输入了 / 才读取命令", () => {
	queries.members = [{ user: mofu, can_speak: false }];
	const { result, rerender } = renderHook(({ content }) => useCommandCandidates("c1", content), {
		initialProps: { content: "/" },
	});
	expect(queries.useChatBotCommands).toHaveBeenLastCalledWith("c1", false);
	expect(result.current.commandCandidates).toBeUndefined();

	queries.members = [{ user: mofu, can_speak: true }];
	rerender({ content: "你好" });
	expect(queries.useChatBotCommands).toHaveBeenLastCalledWith("c1", false);
	rerender({ content: "/" });
	expect(queries.useChatBotCommands).toHaveBeenLastCalledWith("c1", true);
	expect(result.current.commandCandidates).toHaveLength(2);
});
