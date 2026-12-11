import { ApiError } from "@shared/api/error";
import { useQuery } from "@tanstack/react-query";
import { Button, Input, Modal } from "@violet/ui";
import { Network } from "lucide-react";
import { useId, useState } from "react";
import { federationSettingsKey, fetchFederationSettings } from "../api/federation";

/** 展示完整联邦地址，供复制或手动选择。 */
export function FederationAddressField({ address }: { address: string }) {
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
	const settings = useQuery({
		queryKey: federationSettingsKey,
		queryFn: fetchFederationSettings,
		enabled: open,
		retry: false,
	});
	const unavailable = settings.error instanceof ApiError && settings.error.status === 404;
	return (
		<>
			<Button
				iconOnly
				type="button"
				variant="ghost"
				className="size-9 rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
				aria-label="我的联邦地址"
				title="我的联邦地址"
				onClick={() => setOpen(true)}
			>
				<Network className="size-5" />
			</Button>
			<Modal open={open} onOpenChange={setOpen} title="聊天联邦" size="sm">
				{settings.isPending && <p role="status">正在读取联邦地址…</p>}
				{settings.isError && (
					<div className="flex flex-col items-start gap-2">
						<p role="alert">
							{unavailable ? "本站尚未启用聊天联邦" : "读取联邦地址失败"}
						</p>
						{!unavailable && (
							<Button
								size="sm"
								variant="secondary"
								onClick={() => void settings.refetch()}
							>
								重试
							</Button>
						)}
					</div>
				)}
				{settings.isSuccess && <FederationAddressField address={settings.data.address} />}
			</Modal>
		</>
	);
}
