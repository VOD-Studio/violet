import { mofuBotEmbedQuery } from "@entities/mofubot/api/queries";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { SettingsSection } from "@shared/ui/settings-form";
import { useQuery } from "@tanstack/react-query";
import { Button, iconProps } from "@violet/ui";
import { ExternalLink } from "lucide-react";
import { useMofuBotSiteModel, useMofuBotStatus, useOpenMofuBotAdmin } from "../api/queries";
import { MofuBotAccount } from "./MofuBotAccount";

/** 连接状态、首次配置与 MofuBot 自带后台的入口；模型、人设和用量都在那里设置。 */
export function MofuBotConnection() {
	const { data: embed, isLoading, isError } = useQuery(mofuBotEmbedQuery);
	const canManage = useHasPermission("system:manage");
	const { data: status } = useMofuBotStatus(canManage && Boolean(embed));
	const siteModel = useMofuBotSiteModel();
	const openAdmin = useOpenMofuBotAdmin();
	if (isLoading) return <p className="text-sm text-muted-foreground">正在读取连接状态…</p>;
	if (isError) return <p className="text-sm text-destructive">读取连接状态失败，请刷新重试。</p>;
	if (!embed) {
		return (
			<SettingsSection title="尚未连接">
				<p className="text-sm text-muted-foreground">
					MofuBot 没有启动，或 API 正在连接它。启动后会自动连上，稍后回到这个页面查看。
				</p>
			</SettingsSection>
		);
	}
	return (
		<>
			{status?.chat_configured === false && (
				<SettingsSection
					title="还没有对话模型"
					note="指定对话模型后，它才会在群聊和评论区说话"
				>
					<p className="text-sm text-muted-foreground">
						{status.site_model
							? `可以直接沿用网站 LLM 设置里的 ${status.site_model}，它聊天时会消耗这个模型的额度。也可以到 MofuBot 后台添加别的模型。`
							: "网站的 LLM 设置还没有填写密钥和模型。请到 MofuBot 后台的“模型”页添加。"}
					</p>
					{status.site_model && (
						<Button
							size="sm"
							disabled={siteModel.isPending}
							onClick={() => siteModel.mutate()}
						>
							沿用网站的模型
						</Button>
					)}
				</SettingsSection>
			)}
			<SettingsSection
				title="已连接"
				note="在群聊里邀请它的账号就能一起聊天。模型、人设、积极程度和网页聊天窗口在 MofuBot 后台设置"
			>
				{canManage ? (
					<Button
						size="sm"
						variant={
							status?.chat_configured === false && status.site_model
								? "outline"
								: "primary"
						}
						disabled={openAdmin.isPending}
						onClick={() => openAdmin.mutate(embed.script_url)}
					>
						<ExternalLink {...iconProps(14)} />
						打开 MofuBot 后台
					</Button>
				) : (
					<p className="text-sm text-muted-foreground">
						进入 MofuBot 后台需要系统管理权限。
					</p>
				)}
			</SettingsSection>
			{canManage && <MofuBotAccount />}
		</>
	);
}
