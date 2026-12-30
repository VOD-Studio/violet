import { federationSettingsKey, fetchFederationSettings } from "@features/chat/api/federation";
import { SwitchRow } from "@shared/ui/switch-row";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import {
	type FederationPeer,
	useRemoveFederationPeer,
	useSaveFederationPeer,
} from "../api/federation";
import { AdminField } from "./AdminField";
import { CopyLine } from "./CopyLine";
import { EditorColumns, EditorFoot } from "./EditableRow";
import { PeerDrops, type PeerLink } from "./PeerDrops";

export function linkOf(peer: Pick<FederationPeer, "blocked" | "allow_insecure_http">): PeerLink {
	if (peer.blocked) return "blocked";
	return peer.allow_insecure_http ? "plain" : "joined";
}

function check(domain: string, endpoint: string, insecure: boolean, taken: readonly string[]) {
	if (!/^[^\s/:@]+\.[^\s/:@]+$/.test(domain)) return { domain: "只写域名，比如 example.com" };
	if (taken.includes(domain.toLowerCase())) return { domain: "这个站点已经在名单里了" };
	if (!/^https?:\/\/[^\s/]+/.test(endpoint)) return { endpoint: "要以 https:// 开头" };
	if (endpoint.startsWith("http:") && !insecure) {
		return { endpoint: "这是不加密的地址，要用它先打开下面的开关" };
	}
	return null;
}

export interface PeerEditorProps {
	/** 省略时是添加。 */
	peer?: FederationPeer;
	/** 已经在名单里的域名，小写。 */
	taken: readonly string[];
	onClose: () => void;
}

/** 就地编辑一个互通的站点。域名是对方的身份，加上以后不能改。 */
export function PeerEditor({ peer, taken, onClose }: PeerEditorProps) {
	const [domain, setDomain] = useState(peer?.domain ?? "");
	const [endpoint, setEndpoint] = useState(peer?.endpoint ?? "");
	const [insecure, setInsecure] = useState(peer?.allow_insecure_http ?? false);
	const [errors, setErrors] = useState<{ domain?: string; endpoint?: string }>({});
	const save = useSaveFederationPeer();
	const remove = useRemoveFederationPeer();
	const own = useQuery({
		queryKey: federationSettingsKey,
		queryFn: fetchFederationSettings,
		retry: false,
	});
	const ownDomain = own.data?.address.split("@").at(-1);

	const submit = (event: FormEvent) => {
		event.preventDefault();
		if (save.isPending) return;
		const input = {
			domain: domain.trim(),
			endpoint: endpoint.trim(),
			allow_insecure_http: insecure,
		};
		const next = check(input.domain, input.endpoint, insecure, peer ? [] : taken);
		setErrors(next ?? {});
		if (next) return;
		save.mutate(input, {
			onSuccess: () => {
				toast.success(peer ? "存好了" : `加上了 ${input.domain}，等对方也加上你`);
				onClose();
			},
		});
	};

	return (
		<form aria-label={peer ? `编辑 ${peer.domain}` : "添加站点"} onSubmit={submit}>
			<EditorColumns
				previewTitle="对方也要加上你"
				preview={
					<div className="grid justify-items-center gap-1.5 px-3.5 pt-4.5 pb-3.5 text-center">
						<PeerDrops
							className="h-14 w-35"
							link={linkOf({
								blocked: peer?.blocked ?? false,
								allow_insecure_http: insecure,
							})}
						/>
						<p className="px-1.5 pb-2 text-left text-sm/relaxed text-muted-foreground">
							{peer?.blocked
								? "这个站点在配置里屏蔽了，改这里不会恢复互通。"
								: "你这边加好以后，把下面的域名发给对方站长。两边都有对方，水才连得上。"}
						</p>
						{ownDomain && <CopyLine label="复制本站域名" value={ownDomain} />}
					</div>
				}
			>
				<AdminField
					label="站点域名"
					autoFocus={!peer}
					note={peer && "定了就不能改，要换只能移除重加"}
					className="bg-card"
					value={domain}
					placeholder="example.com"
					readOnly={Boolean(peer)}
					error={errors.domain}
					onChange={(value) => {
						setDomain(value);
						setErrors({});
					}}
				/>
				<AdminField
					label="服务地址"
					autoFocus={Boolean(peer)}
					className="bg-card"
					value={endpoint}
					placeholder="https://"
					error={errors.endpoint}
					onChange={(value) => {
						setEndpoint(value);
						setErrors({});
					}}
				/>
				<SwitchRow
					className="mb-2 px-1"
					title="允许不加密的连接"
					detail="只在自己电脑上联调时打开"
					checked={insecure}
					onCheckedChange={(on) => {
						setInsecure(on);
						setErrors({});
					}}
				/>
			</EditorColumns>
			<EditorFoot
				submitLabel={peer ? "保存" : "加上"}
				saving={save.isPending}
				onCancel={onClose}
				removal={
					peer && {
						label: "移除",
						question: `移除 ${peer.domain}？和它的跨站群会停下来。写在配置文件里的站点，服务重启后还会回来。`,
						pending: remove.isPending,
						onConfirm: () =>
							remove.mutate(peer.domain, {
								onSuccess: () => {
									toast.success(`移除了 ${peer.domain}`);
									onClose();
								},
							}),
					}
				}
			/>
		</form>
	);
}
