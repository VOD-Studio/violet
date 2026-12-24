import type { SlashCommandCandidate } from "@shared/ui/rich-text-input/slash-command";
import { useMemo } from "react";
import { useChatBotCommands, useChatMembers } from "../api/queries";
import type { ChatBotCommands } from "../model/types";

/** 把各个机器人的命令排成一列，写明每个命令来自哪个插件；有多个机器人时带上机器人的名字。 */
export function toCommandCandidates(bots: readonly ChatBotCommands[]): SlashCommandCandidate[] {
	return bots.flatMap(({ bot, commands }) => {
		const displayName = bot.display_name || bot.username;
		return commands.map((command) => ({
			id: `${bot.id}-${command.name}`,
			name: command.name,
			aliases: command.aliases,
			description: command.description,
			source: !command.source
				? displayName
				: bots.length > 1
					? `${command.source} · ${displayName}`
					: command.source,
			owner: { id: bot.id, username: bot.username, displayName },
			requiresMention: command.requires_mention,
			admin: command.admin,
		}));
	});
}

/**
 * 当前会话的 `/` 命令候选，正文里出现 `/` 后才读取。
 *
 * @returns 会话里没有能发言的机器人时 `commandCandidates` 为 undefined
 */
export function useCommandCandidates(conversationID: string, content: string) {
	const { data: members } = useChatMembers(conversationID);
	const hasBot = Boolean(members?.some((member) => member.user.is_bot && member.can_speak));
	const { data, isLoading } = useChatBotCommands(conversationID, hasBot && content.includes("/"));
	const commandCandidates = useMemo(
		() => (hasBot ? toCommandCandidates(data ?? []) : undefined),
		[data, hasBot],
	);
	return { commandCandidates, commandsLoading: isLoading };
}
