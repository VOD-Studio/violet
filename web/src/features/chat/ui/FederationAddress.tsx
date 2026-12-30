import { ApiError } from "@shared/api/error";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Input, WaterButton, WaterDialog, WaterSwitch } from "@violet/ui";
import { Network } from "lucide-react";
import { useId, useState } from "react";
import {
	federationSettingsKey,
	fetchFederationSettings,
	updateFederationSettings,
} from "../api/federation";
import { useChatSettings } from "../api/queries";

/** 展示完整联邦地址，供复制或手动选择。 */
function FederationAddressField({ address }: { address: string }) {
	const id = useId();
	return (
		<label className="flex flex-col gap-2" htmlFor={id}>
			我的联邦地址
			<Input id={id} value={address} readOnly copyable copyLabel="复制联邦地址" />
		</label>
	);
}

/** 从聊天列表打开个人联邦地址。 */
export function FederationAddressButton() {
	const [open, setOpen] = useState(false);
	const allowDMID = useId();
	const readID = useId();
	const presenceID = useId();
	const client = useQueryClient();
	const hidden = useChatSettings().data?.hide_online ?? false;
	const settings = useQuery({
		queryKey: federationSettingsKey,
		queryFn: fetchFederationSettings,
		enabled: open,
		retry: false,
	});
	const unavailable = settings.error instanceof ApiError && settings.error.status === 404;
	const privacy = useMutation({
		mutationFn: updateFederationSettings,
		onSuccess: (saved) => client.setQueryData(federationSettingsKey, saved),
	});
	return (
		<>
			<WaterButton
				iconOnly
				size="sm"
				variant="ghost"
				className="text-muted-foreground"
				aria-label="我的联邦地址"
				title="我的联邦地址"
				onClick={() => setOpen(true)}
			>
				<Network className="size-5" />
			</WaterButton>
			<WaterDialog
				className="chat-lake"
				open={open}
				onOpenChange={setOpen}
				title="聊天联邦"
				size="sm"
			>
				{settings.isPending && <p role="status">正在读取联邦地址…</p>}
				{settings.isError && (
					<div className="flex flex-col items-start gap-2">
						<p role="alert">
							{unavailable ? "本站尚未启用聊天联邦" : "读取联邦地址失败"}
						</p>
						{!unavailable && (
							<WaterButton
								size="sm"
								variant="soft"
								onClick={() => void settings.refetch()}
							>
								重试
							</WaterButton>
						)}
					</div>
				)}
				{settings.isSuccess && (
					<div className="flex flex-col gap-4 text-sm">
						<FederationAddressField address={settings.data.address} />
						<div className="grid gap-3 border-t border-border pt-4">
							<label
								className="flex items-center justify-between gap-3"
								htmlFor={allowDMID}
							>
								允许共同房间的远端用户发起私聊
								<WaterSwitch
									id={allowDMID}
									checked={settings.data.allow_federated_dm}
									disabled={privacy.isPending}
									onCheckedChange={(allow) =>
										privacy.mutate({ allow_federated_dm: allow })
									}
								/>
							</label>
							<label
								className="flex items-center justify-between gap-3"
								htmlFor={readID}
							>
								同步联邦消息已读状态
								<WaterSwitch
									id={readID}
									checked={settings.data.share_read_receipts}
									disabled={privacy.isPending}
									onCheckedChange={(share) =>
										privacy.mutate({ share_read_receipts: share })
									}
								/>
							</label>
							<label
								className="flex items-center justify-between gap-3"
								htmlFor={presenceID}
							>
								{hidden ? "同步联邦在线状态（隐身中）" : "同步联邦在线状态"}
								<WaterSwitch
									id={presenceID}
									checked={settings.data.share_presence && !hidden}
									disabled={privacy.isPending || hidden}
									onCheckedChange={(share) =>
										privacy.mutate({ share_presence: share })
									}
								/>
							</label>
							{privacy.error && <p role="alert">{privacy.error.message}</p>}
						</div>
					</div>
				)}
			</WaterDialog>
		</>
	);
}
