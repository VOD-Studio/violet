import { PageShell } from "@features/admin-layout/ui/PageShell";
import { IssueDeviceDialog } from "@features/admin-presence/ui/IssueDeviceDialog";
import { PresenceDevicesSection } from "@features/admin-presence/ui/PresenceDevicesSection";
import { PresenceSettingsSections } from "@features/admin-presence/ui/PresenceSettingsSections";
import { SettingsFrame } from "@features/admin-settings/ui/SettingsFrame";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

/**
 * /admin/presence - Nowbeam 实时状态：公开开关、上报地址与设备凭证。
 */
function AdminPresencePage() {
	const [issueOpen, setIssueOpen] = useState(false);
	return (
		<SettingsFrame>
			<PageShell
				title="站长此刻"
				description="首页 logo 旁显示你在听的歌、在用的应用；数据由设备上的 Nowbeam 上报。"
			>
				<div className="space-y-8">
					<PresenceSettingsSections />
					<PresenceDevicesSection onIssue={() => setIssueOpen(true)} />
				</div>
				<IssueDeviceDialog open={issueOpen} onOpenChange={setIssueOpen} />
			</PageShell>
		</SettingsFrame>
	);
}

export const Route = createFileRoute("/admin/presence")({
	component: AdminPresencePage,
});
