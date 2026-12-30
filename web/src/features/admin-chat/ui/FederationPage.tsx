import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { ListBones } from "@features/chat/ui/ListStates";
import { WaterButton } from "@violet/ui";
import { cn } from "cn";
import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { type FederationPeer, useFederationPeers } from "../api/federation";
import { AdminNote, ChatAdminPage, SHEET } from "./ChatAdminPage";
import { EditableRow, RowList } from "./EditableRow";
import { PeerDrops, type PeerLink } from "./PeerDrops";
import { linkOf, PeerEditor } from "./PeerEditor";

const NEW = "\0new";

/** 和哪些站点互通。没有管理权限时只能看。 */
export function FederationPage() {
	const canManage = useHasPermission("chat:federation-manage");
	const peers = useFederationPeers();
	const [editing, setEditing] = useState<string | null>(null);
	const items = peers.data?.items ?? [];
	const taken = items.map(({ domain }) => domain.toLowerCase());
	const close = () => setEditing(null);
	const add = canManage && (
		<WaterButton onClick={() => setEditing(NEW)}>
			<Plus />
			添加站点
		</WaterButton>
	);
	return (
		<ChatAdminPage page="federation" action={peers.data?.enabled && items.length > 0 && add}>
			{peers.isPending ? (
				<div className={cn(SHEET, "p-2")}>
					<ListBones count={4} />
				</div>
			) : peers.isError ? (
				<AdminNote
					title="站点名单没加载出来"
					detail={peers.error.message}
					onRetry={() => void peers.refetch()}
				/>
			) : !peers.data.enabled ? (
				<AdminNote
					title="跨站还没开"
					detail="本站没有装跨站用的服务，装好并填进配置以后，这里才能加站点"
				/>
			) : items.length === 0 && editing !== NEW ? (
				<AdminNote
					title="还没有互通的站点"
					detail="先问对方站长要域名和服务地址"
					action={add}
				/>
			) : (
				<RowList aria-label="互通的站点">
					{editing === NEW && (
						<EditableRow
							key={NEW}
							editor={<PeerEditor taken={taken} onClose={close} />}
						/>
					)}
					{items.map((peer) => {
						const open = editing === peer.domain;
						return (
							<EditableRow
								key={peer.domain}
								summary={
									<PeerRow
										peer={peer}
										open={open}
										onToggle={
											canManage
												? () => setEditing(open ? null : peer.domain)
												: undefined
										}
									/>
								}
								editor={
									open ? (
										<PeerEditor peer={peer} taken={taken} onClose={close} />
									) : undefined
								}
							/>
						);
					})}
				</RowList>
			)}
		</ChatAdminPage>
	);
}

const STATUS: Record<PeerLink, [string, string?]> = {
	joined: ["加密互通"],
	plain: ["没有加密", "只适合联调"],
	blocked: ["不互通", "已经屏蔽"],
};

function PeerRow({
	peer,
	open,
	onToggle,
}: {
	peer: FederationPeer;
	open: boolean;
	onToggle?: () => void;
}) {
	const link = linkOf(peer);
	const [status, detail] = STATUS[link];
	return (
		<div className="flex min-h-18.5 items-center gap-3 py-2.5 pr-1.5 pl-2.5 md:min-h-19.5 md:gap-3.75 md:pr-3 md:pl-3.5">
			<PeerDrops link={link} className="max-md:h-8 max-md:w-20" />
			<div className={cn("min-w-0 flex-1 leading-snug", link === "blocked" && "opacity-60")}>
				<b className="block truncate font-semibold">{peer.domain}</b>
				<span className="block truncate text-sm text-muted-foreground">
					{peer.endpoint}
				</span>
			</div>
			<span
				className={cn(
					"shrink-0 text-right leading-snug max-md:sr-only",
					link === "plain" && "text-(--destructive-text)",
				)}
			>
				<b className="block font-semibold">{status}</b>
				{detail && (
					<span className="block text-[13px] text-muted-foreground">{detail}</span>
				)}
			</span>
			{onToggle && (
				<WaterButton
					iconOnly
					variant="ghost"
					aria-label={`编辑 ${peer.domain}`}
					aria-expanded={open}
					onClick={onToggle}
				>
					<Pencil />
				</WaterButton>
			)}
		</div>
	);
}
