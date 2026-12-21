import {
	Field,
	SettingsSection,
	SwitchWithState,
} from "@features/admin-settings/ui/settings-fields";
import { Input } from "@violet/ui";
import { toast } from "sonner";
import { useHasPermission } from "@/features/auth/hooks/usePermissions";
import { usePresenceSettings, useUpdatePresenceSettings } from "../api/queries";
import { INGEST_PATH, ingestUrl } from "../lib/ingest-url";

/**
 * 站长此刻的「公开」与「上报」两节：是否向访客公开、Nowbeam 上报地址。
 */
export function PresenceSettingsSections() {
	const canManage = useHasPermission("presence:manage");
	const { data: settings, isLoading } = usePresenceSettings();
	const update = useUpdatePresenceSettings();
	const url =
		typeof window === "undefined" ? INGEST_PATH : ingestUrl(INGEST_PATH, window.location);

	const toggle = async (publicRead: boolean) => {
		try {
			await update.mutateAsync({ public_read: publicRead });
			toast.success(publicRead ? "访客现在可以看到实时状态" : "已对访客隐藏实时状态");
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "保存失败");
		}
	};

	return (
		<>
			<SettingsSection title="公开">
				<SwitchFieldInstant
					label="向访客公开"
					description="开启后首页顶栏显示正在播放、正在使用的应用；关闭时访客看不到，这里仍能看到连接诊断"
					checked={settings?.public_read ?? false}
					disabled={!canManage || isLoading || update.isPending}
					onCheckedChange={toggle}
				/>
			</SettingsSection>
			<SettingsSection title="上报">
				<Field
					label="上报地址"
					description="在 Nowbeam 的「接收端」里填这个地址和下面签发的设备凭证"
				>
					<Input readOnly copyable copyLabel="复制上报地址" value={url} />
				</Field>
			</SettingsSection>
		</>
	);
}

/** 改了立刻保存的开关行（不在表单里）：开关后跟一句状态。 */
function SwitchFieldInstant({
	label,
	description,
	checked,
	disabled,
	onCheckedChange,
}: {
	label: string;
	description: string;
	checked: boolean;
	disabled: boolean;
	onCheckedChange: (v: boolean) => void;
}) {
	return (
		<Field label={label} description={description}>
			<SwitchWithState
				checked={checked}
				disabled={disabled}
				onCheckedChange={onCheckedChange}
			/>
		</Field>
	);
}
