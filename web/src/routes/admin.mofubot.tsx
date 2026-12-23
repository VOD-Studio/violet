import { PageShell } from "@features/admin-layout/ui/PageShell";
import { MofuBotConnection } from "@features/admin-mofubot/ui/MofuBotConnection";
import { SettingsFrame } from "@features/admin-settings/ui/SettingsFrame";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/mofubot")({
	component: AdminMofuBotPage,
});

function AdminMofuBotPage() {
	return (
		<SettingsFrame>
			<PageShell
				title="智能助手"
				description="MofuBot 了解站内公开内容，并以访客自己的权限使用网站功能。"
			>
				<MofuBotConnection />
			</PageShell>
		</SettingsFrame>
	);
}
