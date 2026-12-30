import { mofuBotEmbedQuery } from "@entities/mofubot/api/queries";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { ListBones } from "@features/chat/ui/ListStates";
import { SwitchRow } from "@shared/ui/switch-row";
import { useQuery } from "@tanstack/react-query";
import { WaterButton } from "@violet/ui";
import { cn } from "cn";
import { useState } from "react";
import {
	type MofuBotAccountInfo,
	useMofuBotAccount,
	useUpdateMofuBotAccount,
} from "../api/mofubot";
import { AdminNote, ChatAdminPage, SHEET } from "./ChatAdminPage";
import { MofuAccount } from "./MofuAccount";
import { MofuConnection } from "./MofuConnection";
import { MofuPreview } from "./MofuPreview";

/** 灵伴：连没连上、它的资料，右边是别人看到的回复。 */
export function MofuPage() {
	const embed = useQuery(mofuBotEmbedQuery);
	const canManage = useHasPermission("system:manage");
	const account = useMofuBotAccount(canManage && Boolean(embed.data));
	return (
		<ChatAdminPage page="mofu">
			{embed.isPending ? (
				<div className={cn(SHEET, "p-2")}>
					<ListBones count={3} />
				</div>
			) : embed.isError ? (
				<AdminNote
					title="连接状态没读到"
					detail="看看网络再试一次"
					onRetry={() => void embed.refetch()}
				/>
			) : !embed.data ? (
				<AdminNote
					title="还没连上"
					detail="MofuBot 没有启动，或者正在连。启动以后会自己连上，不用在这里做什么"
				/>
			) : account.data ? (
				<Mofu scriptURL={embed.data.script_url} account={account.data} />
			) : (
				<div className="grid max-w-130 gap-3 md:gap-5">
					<MofuConnection scriptURL={embed.data.script_url} />
					{canManage && (
						<div className={cn(SHEET, "p-2")}>
							{account.isError ? (
								<div role="alert" className="grid justify-items-center gap-3 p-8">
									<b className="font-semibold">资料没加载出来</b>
									<WaterButton
										size="sm"
										variant="soft"
										onClick={() => void account.refetch()}
									>
										再试一次
									</WaterButton>
								</div>
							) : (
								<ListBones count={3} />
							)}
						</div>
					)}
				</div>
			)}
		</ChatAdminPage>
	);
}

function Mofu({ scriptURL, account }: { scriptURL: string; account: MofuBotAccountInfo }) {
	const [name, setName] = useState(account.name);
	const update = useUpdateMofuBotAccount();
	return (
		<div className="grid items-start gap-3 lg:grid-cols-2 lg:gap-5">
			<div className="grid min-w-0 gap-3 lg:gap-5">
				<MofuConnection scriptURL={scriptURL} />
				<MofuAccount account={account} name={name} onNameChange={setName} />
			</div>
			<div className="grid min-w-0 gap-3 lg:gap-5">
				<div className={cn(SHEET, "px-4 py-3 md:px-5.5")}>
					<SwitchRow
						title="参与聊天"
						detail="关掉以后不再收发站里的消息，以前说过的还在"
						checked={account.enabled}
						disabled={update.isPending}
						onCheckedChange={(enabled) => update.mutate({ enabled })}
					/>
					<SwitchRow
						title="给人看思考内容"
						detail="关掉后，步骤里也不留「想了想」"
						checked={account.show_thinking}
						disabled={update.isPending}
						onCheckedChange={(show_thinking) => update.mutate({ show_thinking })}
					/>
					<SwitchRow
						title="默认展开"
						detail="关掉时收成一行，点一下再看"
						checked={account.thinking_default_expanded}
						disabled={update.isPending || !account.show_thinking}
						onCheckedChange={(thinking_default_expanded) =>
							update.mutate({ thinking_default_expanded })
						}
					/>
				</div>
				<MofuPreview
					name={name}
					avatarURL={account.avatar_url}
					enabled={account.enabled}
					showThinking={account.show_thinking}
					expandThinking={account.thinking_default_expanded}
				/>
			</div>
		</div>
	);
}
