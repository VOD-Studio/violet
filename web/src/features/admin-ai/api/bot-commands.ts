import { botKeys } from "@features/admin-bots/api/keys";
import { apiGet } from "@shared/api/request";
import { useQuery } from "@tanstack/react-query";

/** Bot 通过接口发布的一条斜杠命令。 */
export interface AdminBotCommand {
	id: string;
	path: string[];
	description: string;
	arguments: { name: string; type: string; required: boolean }[];
	scope: "conversation" | "global" | string;
}

/** GET /admin/chat-bots/{id}/commands：只读的命令目录。 */
export interface AdminBotCatalog {
	revision: string;
	updated_at: string | null;
	commands: AdminBotCommand[];
}

export const useAdminBotCommands = (botID: string | null) =>
	useQuery({
		queryKey: [...botKeys.all, "commands", botID ?? ""],
		queryFn: () => apiGet<AdminBotCatalog>(`/admin/chat-bots/${botID}/commands`),
		enabled: Boolean(botID),
	});
