import { mofuBotEmbedQuery } from "@entities/mofubot/api/queries";
import { SettingsSection } from "@shared/ui/settings-form";
import { useQuery } from "@tanstack/react-query";
import { Button, iconProps } from "@violet/ui";
import { ExternalLink } from "lucide-react";

/** 连接状态与 MofuBot 自带后台的入口；模型、人设和用量都在那里设置。 */
export function MofuBotConnection() {
	const { data: embed, isLoading, isError } = useQuery(mofuBotEmbedQuery);
	if (isLoading) return <p className="text-sm text-muted-foreground">正在读取连接状态…</p>;
	if (isError) return <p className="text-sm text-destructive">读取连接状态失败，请刷新重试。</p>;
	if (!embed) {
		return (
			<SettingsSection title="尚未连接">
				<p className="text-sm text-muted-foreground">
					启动 MofuBot 并为 API 配置 MOFUBOT_URL 与 MOFUBOT_SITE_KEY 后，重启 API
					即可连接。
				</p>
			</SettingsSection>
		);
	}
	const adminUrl = embed.script_url.replace(/widget\.js$/, "admin/");
	return (
		<SettingsSection title="已连接" note="模型、人设、窗口外观和用量在 MofuBot 后台设置">
			<Button size="sm" asChild>
				<a href={adminUrl} target="_blank" rel="noreferrer">
					<ExternalLink {...iconProps(14)} />
					打开 MofuBot 后台
				</a>
			</Button>
		</SettingsSection>
	);
}
