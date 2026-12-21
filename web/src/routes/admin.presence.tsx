import { PageShell } from "@features/admin-layout/ui/PageShell";
import { IssueDeviceDialog } from "@features/admin-presence/ui/IssueDeviceDialog";
import { PresenceDevicesCard } from "@features/admin-presence/ui/PresenceDevicesCard";
import { PresenceSettingsCard } from "@features/admin-presence/ui/PresenceSettingsCard";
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
				description="首页显示你在听的歌、在用的应用；数据由设备上的 Nowbeam 上报，这里管理设备凭证与是否向访客公开。"
			>
				<div className="grid grid-cols-1 gap-4">
					<PresenceSettingsCard />
					<PresenceDevicesCard onIssue={() => setIssueOpen(true)} />
				</div>
				<IssueDeviceDialog open={issueOpen} onOpenChange={setIssueOpen} />
			</PageShell>
		</SettingsFrame>
	);
}

export const Route = createFileRoute("/admin/presence")({
	component: AdminPresencePage,
});
