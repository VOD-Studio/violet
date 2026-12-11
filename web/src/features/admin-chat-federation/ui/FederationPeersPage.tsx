import { PageShell } from "@features/admin-layout/ui/PageShell";
import { useClientPagination } from "@features/admin-shared/ui/data-table";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, DataTable, type DataTableColumn, Input, Modal } from "@violet/ui";
import { type FormEvent, useId, useState } from "react";
import {
	type FederationPeer,
	type FederationPeerInput,
	listFederationPeers,
	removeFederationPeer,
	saveFederationPeer,
} from "../api/client";

const peersKey = ["admin", "chat-federation", "peers"] as const;
const emptyPeers: FederationPeer[] = [];
const blankPeer = { domain: "", endpoint: "", allow_insecure_http: false };

export function FederationPeersPage() {
	const canManage = useHasPermission("chat:federation-manage");
	const queryClient = useQueryClient();
	const peers = useQuery({ queryKey: peersKey, queryFn: listFederationPeers });
	const { pagedData, pagination } = useClientPagination(peers.data?.items ?? emptyPeers);
	const [draft, setDraft] = useState<FederationPeerInput | null>(null);
	const [editing, setEditing] = useState(false);
	const [removing, setRemoving] = useState<FederationPeer | null>(null);
	const domainID = useId();
	const endpointID = useId();

	const save = useMutation({
		mutationFn: saveFederationPeer,
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: peersKey });
			setDraft(null);
		},
	});
	const remove = useMutation({
		mutationFn: removeFederationPeer,
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: peersKey });
			setRemoving(null);
		},
	});

	function openEditor(peer?: FederationPeer) {
		save.reset();
		setEditing(!!peer);
		setDraft(peer ?? blankPeer);
	}

	function submit(event: FormEvent) {
		event.preventDefault();
		if (draft) {
			save.mutate({
				domain: draft.domain.trim(),
				endpoint: draft.endpoint.trim(),
				allow_insecure_http: draft.allow_insecure_http,
			});
		}
	}

	const columns: DataTableColumn<FederationPeer>[] = [
		{ key: "domain", header: "联邦域名", cell: (peer) => peer.domain },
		{ key: "endpoint", header: "服务地址", cell: (peer) => peer.endpoint },
		{
			key: "status",
			header: "连接策略",
			cell: (peer) =>
				peer.blocked ? "已屏蔽" : peer.allow_insecure_http ? "允许明文 HTTP" : "HTTPS",
		},
	];
	if (canManage) {
		columns.push({
			key: "actions",
			header: "操作",
			sticky: "right",
			hideable: false,
			stopClickPropagation: true,
			cell: (peer) => (
				<div className="flex gap-2">
					<Button size="sm" variant="ghost" onClick={() => openEditor(peer)}>
						编辑
					</Button>
					<Button
						size="sm"
						variant="ghost"
						onClick={() => {
							remove.reset();
							setRemoving(peer);
						}}
					>
						移除
					</Button>
				</div>
			),
		});
	}

	return (
		<PageShell
			title="聊天联邦"
			description="管理 Kizuna 对端白名单。双方都允许彼此后，才能在联邦房间中通信。"
			action={
				canManage && peers.data?.enabled ? (
					<Button size="sm" onClick={() => openEditor()}>
						添加对端
					</Button>
				) : undefined
			}
		>
			<div className="min-h-0 flex-1">
				<DataTable
					caption="联邦对端"
					data={pagedData}
					columns={columns}
					keyExtractor={(peer) => peer.domain}
					pagination={pagination}
					loading={peers.isLoading}
					error={peers.error}
					errorTitle="无法读取 Kizuna 白名单"
					emptyTitle={
						peers.data?.enabled === false ? "本站尚未配置 Kizuna" : "白名单为空"
					}
				/>
			</div>
			{draft && (
				<Modal
					open
					onOpenChange={(open) => {
						if (!open && !save.isPending) setDraft(null);
					}}
					title={editing ? "编辑联邦对端" : "添加联邦对端"}
					size="sm"
				>
					<form className="flex flex-col gap-4" onSubmit={submit}>
						<label className="flex flex-col gap-2" htmlFor={domainID}>
							联邦域名
							<Input
								id={domainID}
								value={draft.domain}
								readOnly={editing}
								required
								autoCapitalize="none"
								onChange={(event) =>
									setDraft({ ...draft, domain: event.target.value })
								}
							/>
						</label>
						<label className="flex flex-col gap-2" htmlFor={endpointID}>
							服务地址
							<Input
								id={endpointID}
								type="url"
								placeholder="https://chat.example.com"
								value={draft.endpoint}
								required
								onChange={(event) =>
									setDraft({ ...draft, endpoint: event.target.value })
								}
							/>
						</label>
						<label className="flex items-center gap-2">
							<input
								type="checkbox"
								checked={draft.allow_insecure_http}
								onChange={(event) =>
									setDraft({
										...draft,
										allow_insecure_http: event.target.checked,
									})
								}
							/>
							允许明文 HTTP（联调用）
						</label>
						{save.error && <p role="alert">{save.error.message}</p>}
						<div className="flex justify-end gap-2">
							<Button
								variant="ghost"
								onClick={() => setDraft(null)}
								disabled={save.isPending}
							>
								取消
							</Button>
							<Button type="submit" disabled={save.isPending}>
								保存
							</Button>
						</div>
					</form>
				</Modal>
			)}
			{removing && (
				<Modal
					open
					onOpenChange={(open) => {
						if (!open && !remove.isPending) setRemoving(null);
					}}
					title={`移除 ${removing.domain}`}
					description="移除后，本站边车将停止和这个对端通信。配置文件中的对端仍会在边车重启时加载。"
					size="sm"
					footer={
						<>
							<Button
								variant="ghost"
								onClick={() => setRemoving(null)}
								disabled={remove.isPending}
							>
								取消
							</Button>
							<Button
								variant="destructive"
								onClick={() => remove.mutate(removing.domain)}
								disabled={remove.isPending}
							>
								移除对端
							</Button>
						</>
					}
				>
					{remove.error && <p role="alert">{remove.error.message}</p>}
				</Modal>
			)}
		</PageShell>
	);
}
